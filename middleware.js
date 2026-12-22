const renderError = require('./render-error');
const { isObjectIdOrHexString } = require('mongoose');
const Spot = require('./models/spot');
const Review = require('./models/review');

const spotFormPath = /^\/spots\/(new|[\da-f]{24}\/edit)$/i;

module.exports.isLoggedIn = (req, res, next) => {
  if (!req.isAuthenticated()) {
    const path = req.originalUrl.split('?')[0];
    if (req.method === 'GET' && spotFormPath.test(path)) req.session.returnTo = path;
    req.flash('error', 'ログインしてください');
    return res.redirect('/login');
  }
  if (req.user.deletionPending) {
    if (req.method === 'GET') return res.redirect('/account');
    return res.status(403).send('退会手続き中は変更できません。');
  }
  next();
};

module.exports.validSpotId = (req, res, next) => {
  if (!isObjectIdOrHexString(req.params.id)) return res.status(400).send('スポットIDが無効です。');
  next();
};

module.exports.isAuthor = async (req, res, next) => {
  const spot = await Spot.findById(req.params.id);
  if (!spot) return renderError(res, 404, 'スポットが見つかりませんでした。');
  if (spot.sourceType === 'official' || !spot.author?.equals(req.user._id)) return res.status(403).send('このスポットを変更する権限がありません。');
  if (spot.deletionPending && req.method !== 'DELETE') {
    return res.status(409).send('スポットの削除処理が残っています。詳細画面から削除を再試行してください。');
  }
  req.spot = spot;
  next();
};

module.exports.isReviewAuthor = async (req, res, next) => {
  const { id, reviewId } = req.params;
  if (!isObjectIdOrHexString(reviewId)) return res.status(400).send('レビューIDが無効です。');
  if (!(await Spot.exists({ _id: id, reviews: reviewId }))) {
    return renderError(res, 404, 'このスポットのレビューが見つかりませんでした。');
  }
  const review = await Review.findById(reviewId).select('author');
  if (!review) return renderError(res, 404, 'レビューが見つかりませんでした。');
  if (!review.author?.equals(req.user._id)) return res.status(403).send('このレビューを削除する権限がありません。');
  next();
};
