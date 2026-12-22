const express = require('express');
const Users = require('../controllers/users');
const Account = require('../controllers/account');
const Credentials = require('../controllers/credentials');
const { guardWrite } = require('../write-gate');
const { isLoggedIn } = require('../middleware');
const { noFormFields } = require('../validation');

const router = express.Router();
const windowMs = 15 * 60 * 1000;

function limitRequests(limit, keyFor = req => req.ip) {
  const counts = new Map();
  let resetAt = 0;
  return (req, res, next) => {
    const now = Date.now();
    if (now >= resetAt) {
      resetAt = now + windowMs;
      counts.clear();
    }

    const key = keyFor(req);
    const count = counts.get(key) || 0;
    if (count >= limit || (!count && counts.size >= 10000)) {
      res.set('Retry-After', String(Math.ceil((resetAt - now) / 1000)));
      return res.status(429).send('試行回数が上限に達しました。時間をおいて再度お試しください。');
    }
    counts.set(key, count + 1);
    next();
  };
}

const limitLoginIp = limitRequests(20);
const limitLoginAccount = limitRequests(10, req => {
  const name = req.body?.username;
  return JSON.stringify([req.ip, typeof name === 'string' ? name.slice(0, 1024) : '']);
});

router.route('/register')
  .get(Users.renderRegister)
  .post(limitRequests(5), guardWrite(Users.register));

router.route('/login')
  .get(Users.renderLogin)
  .post(limitLoginIp, limitLoginAccount, guardWrite(Users.login));

function accountSession(req, res, next) {
  if (!req.isAuthenticated()) return res.redirect('/login?next=account');
  next();
}

router.get('/account', accountSession, Account.settings);
router.get('/account/details', isLoggedIn, Account.details);
router.route('/account/username')
  .get(isLoggedIn, Credentials.showUsername)
  .post(isLoggedIn, Credentials.updateUsername);
router.route('/account/email')
  .get(isLoggedIn, Credentials.showEmail)
  .post(isLoggedIn, Credentials.updateEmail);
router.route('/account/password')
  .get(isLoggedIn, Credentials.showPassword)
  .post(isLoggedIn, Credentials.updatePassword);
router.get('/account/delete', accountSession, Account.confirm);
router.post('/account/delete', accountSession, limitRequests(5, req => String(req.user._id)), Account.remove);

router.post('/logout', isLoggedIn, noFormFields, Users.logout);

module.exports = router;
