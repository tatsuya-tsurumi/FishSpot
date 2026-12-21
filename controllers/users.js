const Joi = require('joi');
const passport = require('passport');
const User = require('../models/user');

const registration = Joi.object({
  username: Joi.string().trim().min(3).max(30).pattern(/^[\p{L}\p{N}_-]+$/u).required(),
  email: Joi.string().trim().lowercase().max(254).email().required(),
  password: Joi.string().min(15).max(128).required()
});
const duplicateMessage = '登録できませんでした。入力を確認してください。';
const loginMessage = 'ユーザー名またはパスワードが正しくありません。';

module.exports.renderRegister = (req, res) => res.render('users/register');

module.exports.register = async (req, res, next) => {
  const { error, value } = registration.validate(req.body || {}, { stripUnknown: true });
  if (error) {
    return res.status(400).render('users/register', {
      error: ['ユーザー名は3〜30文字（文字・数字・_・-）、パスワードは15〜128文字です。メールアドレスの形式も確認してください。']
    });
  }

  const { username, email, password } = value;
  const rejectRegistration = () => res.status(409).render('users/register', { error: [duplicateMessage] });
  let user;
  try {
    if (await User.exists({ email }).collation({ locale: 'en', strength: 2 })) return rejectRegistration();
    user = await User.register(new User({ username, email }), password);
  } catch (err) {
    if (err.code === 11000 || err.name === 'UserExistsError') return rejectRegistration();
    if (err.name === 'ValidationError') {
      return res.status(400).render('users/register', { error: [duplicateMessage] });
    }
    return next(err);
  }
  req.logIn(user, err => {
    if (err) return next(err);
    req.flash('success', 'ユーザー登録が完了しました');
    res.redirect('/spots');
  });
};

module.exports.renderLogin = (req, res) => res.render('users/login');

module.exports.login = (req, res, next) => {
  const rejectLogin = () => res.status(401).render('users/login', { error: [loginMessage] });
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || !username || username.length > 1024 ||
      typeof password !== 'string' || !password || password.length > 1024) return rejectLogin();

  const returnTo = req.session.returnTo;
  const target = /^\/spots\/(new|[\da-f]{24}\/edit)$/i.test(returnTo) ? returnTo : '/spots';
  passport.authenticate('local', (err, user) => {
    if (err) return next(err);
    if (!user) return rejectLogin();
    req.logIn(user, err => {
      if (err) return next(err);
      req.flash('success', 'おかえりなさい');
      res.redirect(target);
    });
  })(req, res, next);
};

module.exports.logout = (req, res, next) => {
  req.logout(err => {
    if (err) return next(err);
    req.session.destroy(err => {
      if (err) return next(err);
      req.app.locals.clearSessionCookie(res);
      res.redirect('/spots');
    });
  });
};
