const Joi = require('joi');
const passport = require('passport');
const { randomUUID } = require('node:crypto');
const User = require('../models/user');
const AccountDeletion = require('../models/account-deletion');
const { terms, privacy } = require('../legal-pages');
const { username, email, newPassword } = require('../validation');

function establishSession(req, user) {
  return new Promise((resolve, reject) => {
    req.logIn(user, error => error ? reject(error) : resolve());
  });
}

const registration = Joi.object({
  username,
  email,
  password: newPassword,
  passwordConfirmation: Joi.string().valid(Joi.ref('password')).required(),
  consent: Joi.string().strict().valid('yes').required(),
  termsVersion: Joi.string().strict().valid(terms.version).required(),
  privacyVersion: Joi.string().strict().valid(privacy.version).required()
});
const login = Joi.object({
  username: Joi.string().max(1024).required(),
  password: Joi.string().max(1024).required()
}).required();
const invalidRegistrationMessage = '登録内容を確認してください。すでにアカウントをお持ちの場合はログインしてください。';
const loginMessage = 'ユーザー名またはパスワードが正しくありません。';

function logRegistrationFailure(code) {
  console.error(JSON.stringify({ event: 'registration_failed', requestId: randomUUID(), code }));
}

function renderRegistration(req, res, status = 200, message, consentError) {
  const fields = {};
  for (const [key, limit] of [['username', 30], ['email', 254]]) {
    fields[key] = typeof req.body?.[key] === 'string' ? req.body[key].slice(0, limit) : '';
  }
  fields.consent = req.body?.consent === 'yes' && req.body.termsVersion === terms.version && req.body.privacyVersion === privacy.version;
  return res.status(status).render('users/register', {
    fields, consentError, termsVersion: terms.version, privacyVersion: privacy.version,
    pageTitle: '無料登録', error: message ? [message] : res.locals.error
  });
}

module.exports.renderRegister = (req, res) => renderRegistration(req, res);

module.exports.register = async (req, res) => {
  const { error, value } = registration.validate(req.body || {}, { abortEarly: false });
  if (error) {
    if (error.details.some(detail => ['termsVersion', 'privacyVersion'].includes(detail.path[0]))) {
      return renderRegistration(req, res, 400, undefined, '最新の利用規約とプライバシーポリシーを確認し、改めて同意してください。');
    }
    const mismatched = error.details.some(detail => detail.path[0] === 'passwordConfirmation');
    const consentError = error.details.some(detail => detail.path[0] === 'consent');
    if (consentError) return renderRegistration(req, res, 400, undefined, '利用規約とプライバシーポリシーへの同意が必要です。');
    return renderRegistration(req, res, 400, mismatched ? 'パスワード確認が一致しません。' :
      invalidRegistrationMessage);
  }

  const { username, email, password } = value;
  const rejectRegistration = () => renderRegistration(req, res, 400, invalidRegistrationMessage);
  let user;
  try {
    if (await User.emailOwner(email)) return rejectRegistration();
    user = await User.register(new User({
      username, email, termsVersion: terms.version, privacyVersion: privacy.version, consentedAt: new Date()
    }), password);
  } catch (err) {
    if (err.code === 11000 || err.name === 'UserExistsError' || err.name === 'ValidationError') {
      return rejectRegistration();
    }
    logRegistrationFailure('account_save_failed');
    return renderRegistration(req, res, 503, '登録の完了を確認できませんでした。再登録の前にログインをお試しください。');
  }
  try {
    await establishSession(req, user);
    req.flash('success', 'ユーザー登録が完了しました');
    await new Promise((resolve, reject) => req.session.save(error => error ? reject(error) : resolve()));
  } catch {
    logRegistrationFailure('session_setup_failed');
    // Suppress any automatic session save or Set-Cookie on the fallback response.
    req.session = null;
    req.app.locals.clearSessionCookie(res);
    res.locals.currentUser = null;
    return res.status(503).render('users/registration-complete', { pageTitle: '登録完了' });
  }
  res.redirect('/');
};

module.exports.renderLogin = (req, res) => {
  if (req.query.next === 'post') req.session.returnTo = '/spots/new';
  if (req.query.next === 'account') req.session.returnTo = '/account';
  const success = req.query.credentials === 'updated'
    ? ['アカウント情報を変更しました。再度ログインしてください。']
    : res.locals.success;
  res.render('users/login', { pageTitle: 'ログイン', success });
};

module.exports.login = async (req, res) => {
  const rejectLogin = () => res.status(401).render('users/login', {
    pageTitle: 'ログイン', error: [loginMessage],
    username: typeof req.body?.username === 'string' ? req.body.username.slice(0, 1024) : ''
  });
  if (login.validate(req.body).error) return rejectLogin();

  const returnTo = req.session.returnTo;
  const target = returnTo === '/account' || /^\/spots\/(new|[\da-f]{24}\/edit)$/i.test(returnTo) ? returnTo : '/';
  const user = await new Promise((resolve, reject) => {
    passport.authenticate('local', (error, account) => error ? reject(error) : resolve(account))(req, res, reject);
  });
  if (!user || user.restrictedAt || await AccountDeletion.exists({ _id: user._id })) return rejectLogin();

  await establishSession(req, user);
  req.flash('success', 'おかえりなさい');
  res.redirect(target);
};

module.exports.logout = (req, res, next) => {
  req.logout(err => {
    if (err) return next(err);
    // Passport invalidates the authenticated session and creates a new anonymous session.
    req.flash('success', 'ログアウトしました');
    res.redirect('/');
  });
};
