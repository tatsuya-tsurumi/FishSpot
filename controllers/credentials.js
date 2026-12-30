const Joi = require('joi');
const User = require('../models/user');
const AccountDeletion = require('../models/account-deletion');
const { username, email, newPassword } = require('../validation');
const { beginExclusiveWrite } = require('../write-gate');
const { removeUserSessions } = require('../session-store');
const renderError = require('../render-error');

const currentPassword = Joi.string().max(1024).required();
const schemas = {
  username: Joi.object({ username, currentPassword }).required(),
  email: Joi.object({ email, currentPassword }).required(),
  password: Joi.object({
    currentPassword,
    newPassword,
    passwordConfirmation: Joi.string().valid(Joi.ref('newPassword')).required()
  }).required()
};
const fieldMessages = {
  username: 'ユーザー名は3〜30文字の文字・数字・アンダースコア・ハイフンで入力してください。',
  email: '有効なメールアドレスを入力してください。',
  currentPassword: '現在のパスワードを入力してください。',
  newPassword: '新しいパスワードは15〜128文字で入力してください。',
  passwordConfirmation: '新しいパスワードと確認入力を一致させてください。'
};

const failures = new Map();
const windowMs = 15 * 60 * 1000;
const maxFailures = 5;
const maxAccounts = 10000;

function recentFailures(id, now) {
  if (failures.size >= maxAccounts) {
    for (const [key, times] of failures) {
      if (times.at(-1) <= now - windowMs) failures.delete(key);
    }
  }
  const recent = (failures.get(id) ?? []).filter(time => time > now - windowMs);
  if (!recent.length) failures.delete(id);
  return recent;
}

const titles = { username: 'ユーザー名の変更', email: 'メールアドレスの変更', password: 'パスワードの変更' };
const duplicateMessages = { username: 'そのユーザー名はすでに使用されています。', email: 'そのメールアドレスはすでに使用されています。' };

async function renderChange(req, res, mode, status = 200, fields = {}, notice) {
  const isEmail = mode === 'email';
  const value = req.body?.[mode];
  const submittedValue = typeof value === 'string' && mode !== 'password' ? value.slice(0, isEmail ? 254 : 30) : '';
  let currentValue = req.user.username;
  if (isEmail) {
    const profile = await User.findById(req.user._id).select('email').lean();
    if (!profile) return res.redirect(303, '/login');
    currentValue = profile.email;
  }
  return res.set('Cache-Control', 'private, no-store').status(status).render('users/account-change', {
    mode, fields, submittedValue, currentValue, pageTitle: titles[mode],
    error: notice ? [notice] : res.locals.error
  });
}

function change(mode) {
  return async (req, res) => {
    const { error, value } = schemas[mode].validate(req.body, { abortEarly: false });
    if (error) {
      const fields = {};
      for (const { path: [name] } of error.details) {
        if (Object.hasOwn(fieldMessages, name)) fields[name] = fieldMessages[name];
      }
      return renderChange(req, res, mode, 400, fields, '入力内容を確認してください。');
    }

    const release = beginExclusiveWrite();
    if (!release) return renderChange(req, res, mode, 409, {}, '別の処理が進行中です。少し待ってから再度お試しください。');
    try {
      const filter = User.sessionFilter(req.session.passport?.user);
      const account = filter && await User.findOne(filter).select('username email +hash +salt');
      if (!account) return res.redirect(303, '/login');
      if (await AccountDeletion.exists({ _id: account._id })) return renderError(res, 403, '退会手続き中は変更できません。');

      const id = String(account._id);
      const now = Date.now();
      const attempts = recentFailures(id, now);
      if (attempts.length >= maxFailures || (!attempts.length && failures.size >= maxAccounts)) {
        const remaining = (attempts[0] ?? now) + windowMs - now;
        res.set('Retry-After', String(Math.ceil(remaining / 1000)));
        return renderChange(req, res, mode, 429, { currentPassword: '試行回数の上限に達しました。時間をおいて再度お試しください。' });
      }

      if (!(await account.authenticate(value.currentPassword)).user) {
        failures.set(id, [...attempts, Date.now()]);
        return renderChange(req, res, mode, 401, { currentPassword: '現在のパスワードが正しくありません。' });
      }

      let replacement;
      if (mode === 'username') {
        if (value.username === account.username) return renderChange(req, res, mode, 400, { username: '現在とは異なるユーザー名を入力してください。' });
        replacement = { username: value.username };
      } else if (mode === 'email') {
        if (value.email === account.email.trim().toLowerCase()) {
          return renderChange(req, res, mode, 400, { email: '現在とは異なるメールアドレスを入力してください。' });
        }
        if (await User.emailOwner(value.email, account._id)) {
          return renderChange(req, res, mode, 409, { email: duplicateMessages.email });
        }
        replacement = { email: value.email };
      } else {
        if (value.newPassword === value.currentPassword) {
          return renderChange(req, res, mode, 400, { newPassword: '現在とは異なるパスワードを入力してください。' });
        }
        await account.setPassword(value.newPassword);
        replacement = { hash: account.hash, salt: account.salt };
      }

      let updated;
      try {
        updated = await User.updateOne(filter, {
          $set: { ...replacement, authVersion: (req.session.passport.user.version ?? 0) + 1 }
        }, { runValidators: true });
      } catch (failure) {
        if (failure.code === 11000 && duplicateMessages[mode]) {
          return renderChange(req, res, mode, 409, { [mode]: duplicateMessages[mode] });
        }
        throw failure;
      }
      if (!updated.matchedCount) return res.redirect(303, '/login');

      req.session = null;
      req.app.locals.clearSessionCookie(res);
      try {
        await removeUserSessions(req.app.locals.sessionStore, { _id: account._id });
      } catch {
        // The changed version already blocks all old sessions.
        console.error('Expired account sessions could not all be removed');
      }
      return res.redirect(303, '/login?credentials=updated');
    } catch {
      console.error('Account credentials could not be updated');
      return renderChange(req, res, mode, 503, {}, '変更の完了を確認できませんでした。アカウント設定をご確認ください。');
    } finally {
      release();
    }
  };
}

module.exports = {
  showUsername: (req, res) => renderChange(req, res, 'username'),
  showEmail: (req, res) => renderChange(req, res, 'email'),
  showPassword: (req, res) => renderChange(req, res, 'password'),
  updateUsername: change('username'),
  updateEmail: change('email'),
  updatePassword: change('password')
};
