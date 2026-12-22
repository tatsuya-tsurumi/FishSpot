const Joi = require('joi');
const User = require('../models/user');
const { requestDeletion, processDeletion } = require('../account-deletion');
const { beginExclusiveWrite } = require('../write-gate');

const confirmation = Joi.object({
  password: Joi.string().max(1024).required(),
  consent: Joi.string().valid('yes').required()
}).required();

function renderSettings(req, res, status = 200, message) {
  res.set('Cache-Control', 'private, no-store');
  return res.status(status).render('users/account-delete', { pageTitle: 'アカウントの削除', error: message ? [message] : res.locals.error });
}

async function renderProfile(req, res, view, pageTitle) {
  res.set('Cache-Control', 'private, no-store');
  const profile = await User.findById(req.user._id).select('username email').lean();
  if (!profile) return res.redirect('/login');
  res.render(view, { profile, pageTitle });
}

module.exports.settings = (req, res) => renderProfile(req, res, 'users/account', 'アカウント設定');
module.exports.details = (req, res) => renderProfile(req, res, 'users/account-details', 'アカウント情報の変更');

module.exports.confirm = (req, res) => renderSettings(req, res);

module.exports.remove = async (req, res) => {
  const { error, value } = confirmation.validate(req.body);
  if (error) return renderSettings(req, res, 400, '現在のパスワードと削除への同意を確認してください。');

  const release = beginExclusiveWrite();
  if (!release) return renderSettings(req, res, 409, '処理中の操作があります。少し待ってから再度お試しください。');
  try {
    const userId = req.user._id;
    const filter = User.sessionFilter(req.session.passport?.user);
    const account = filter && await User.findOne(filter).select('+hash +salt');
    if (!account || !(await account.authenticate(value.password)).user) {
      return renderSettings(req, res, 401, '現在のパスワードを確認してください。');
    }

    await requestDeletion(userId);
    res.locals.deletionPending = true;
    res.locals.currentUser = null;

    if (!await processDeletion(userId, req.app.locals.sessionStore)) {
      return renderSettings(req, res, 503, '画像などの削除が完了していません。この画面から退会を再試行できます。');
    }

    // All stored sessions were removed together. Suppress saving the current one.
    req.session = null;
    req.app.locals.clearSessionCookie(res);
    return res.set('Cache-Control', 'private, no-store').render('users/account-deleted', { pageTitle: '退会完了', hideMobileNav: true });
  } catch {
    console.error('Account deletion could not be completed');
    return renderSettings(req, res, 503, '退会の完了を確認できませんでした。設定画面で処理状況を確認し、再試行できない場合は運営へお問い合わせください。');
  } finally {
    release();
  }
};
