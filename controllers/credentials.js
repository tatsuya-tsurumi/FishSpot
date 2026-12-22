const Joi = require('joi');
const User = require('../models/user');
const AccountDeletion = require('../models/account-deletion');
const { username, newPassword } = require('../validation');
const { beginExclusiveWrite } = require('../write-gate');
const { removeUserSessions } = require('../session-store');

const currentPassword = Joi.string().max(1024).required();
const schemas = {
  username: Joi.object({ username, currentPassword }).required(),
  password: Joi.object({
    currentPassword,
    newPassword,
    passwordConfirmation: Joi.string().valid(Joi.ref('newPassword')).required()
  }).required()
};
const fieldMessages = {
  username: 'ユーザー名は3〜30文字の文字・数字・アンダースコア・ハイフンで入力してください。',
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

function renderChange(req, res, mode, status = 200, fields = {}, notice) {
  const value = req.body?.username;
  const submittedName = typeof value === 'string' ? value.slice(0, 30) : '';
  return res.set('Cache-Control', 'private, no-store').status(status).render('users/account-change', {
    mode, fields, submittedName, accountName: req.user.username,
    pageTitle: mode === 'username' ? 'ユーザー名の変更' : 'パスワードの変更',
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
      const account = filter && await User.findOne(filter).select('username +hash +salt');
      if (!account) return res.redirect(303, '/login');
      if (await AccountDeletion.exists({ _id: account._id })) return res.status(403).send('退会手続き中は変更できません。');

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
        if (mode === 'username' && failure.code === 11000) {
          return renderChange(req, res, mode, 409, { username: 'そのユーザー名はすでに使用されています。' });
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
  showPassword: (req, res) => renderChange(req, res, 'password'),
  updateUsername: change('username'),
  updatePassword: change('password')
};
