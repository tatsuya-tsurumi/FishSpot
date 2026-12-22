const renderError = require('../render-error');
const Review = require('../models/review');
const Spot = require('../models/spot');
const { userSources } = require('../spot-fields');
const AccountDeletion = require('../models/account-deletion');

module.exports.createReview = async (req, res) => {
  const { id } = req.params;
  const activeSpot = { _id: id, deletionPending: { $ne: true } };
  const spot = await Spot.findOne(activeSpot).select('author sourceType').lean();
  if (!spot || (spot.author && userSources.includes(spot.sourceType ?? null) &&
      await AccountDeletion.exists({ _id: spot.author }))) {
    return renderError(res, 404, '投稿先のスポットが見つかりませんでした。');
  }

  const { body, rating } = req.body.review;
  const review = await Review.create({ body, rating: Number(rating), author: req.user._id });
  let result;
  try {
    result = await Spot.updateOne(activeSpot, { $push: { reviews: review._id }, $inc: { __v: 1 } });
  } catch (error) {
    // An uncertain write may already have associated the review with the spot.
    if (error.name === 'MongoServerError' && error.code === 121) {
      await Review.deleteOne({ _id: review._id, author: req.user._id });
    } else {
      console.error('Check review association after an uncertain DB write:', id, String(review._id));
    }
    throw error;
  }
  if (!result.matchedCount) {
    await Review.deleteOne({ _id: review._id, author: req.user._id });
    return renderError(res, 404, 'スポットが見つかりませんでした。');
  }
  req.flash('success', 'レビューの投稿が完了しました');
  res.redirect(`/spots/${id}`);
};

module.exports.deleteReview = async (req, res) => {
  const { id, reviewId } = req.params;
  await Review.deleteOne({ _id: reviewId, author: req.user._id });
  const unlink = () => Spot.updateOne({ _id: id, reviews: reviewId, deletionPending: { $ne: true } }, {
    $pull: { reviews: reviewId },
    $inc: { __v: 1 }
  });
  try {
    await unlink();
  } catch {
    // The filter makes it safe to retry if the first update was committed.
    try {
      await unlink();
    } catch (error) {
      console.error('Check spot review reference after failed unlink:', id, reviewId);
      throw error;
    }
  }
  req.flash('success', 'レビューを削除しました');
  res.redirect(`/spots/${id}`);
};
