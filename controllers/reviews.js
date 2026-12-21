const Review = require('../models/review');
const Spot = require('../models/spot');

module.exports.createReview = async (req, res) => {
  const { id } = req.params;
  if (!(await Spot.exists({ _id: id }))) return res.status(404).send('スポットが見つかりませんでした。');

  const { body, rating } = req.body?.review || {};
  if (typeof body !== 'string' || typeof rating !== 'string' || !/^[1-5]$/.test(rating)) {
    return res.status(400).send('レビューの入力を確認してください。');
  }

  const review = await Review.create({ body, rating, author: req.user._id });
  let result;
  try {
    result = await Spot.updateOne({ _id: id }, { $push: { reviews: review._id }, $inc: { __v: 1 } });
  } catch (error) {
    await Review.deleteOne({ _id: review._id, author: req.user._id });
    throw error;
  }
  if (!result.matchedCount) {
    await Review.deleteOne({ _id: review._id, author: req.user._id });
    return res.status(404).send('スポットが見つかりませんでした。');
  }
  req.flash('success', 'レビューの投稿が完了しました');
  res.redirect(`/spots/${id}`);
};

module.exports.deleteReview = async (req, res) => {
  const { id, reviewId } = req.params;
  const result = await Spot.updateOne({ _id: id, reviews: reviewId }, {
    $pull: { reviews: reviewId },
    $inc: { __v: 1 }
  });
  if (!result.matchedCount) return res.status(404).send('このスポットのレビューが見つかりませんでした。');

  await Review.deleteOne({ _id: reviewId, author: req.user._id });
  req.flash('success', 'レビューを削除しました');
  res.redirect(`/spots/${id}`);
};
