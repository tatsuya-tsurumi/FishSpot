const Spot = require('./models/spot');
const Review = require('./models/review');
const { deleteImages } = require('./cloudinary');

function spotVersion(spot) {
  return { _id: spot._id, __v: spot.__v ?? { $exists: false } };
}

async function removeSpot(filter, approved) {
  // Retain the links for retry until the database deletion succeeds.
  const spot = await Spot.findOneAndUpdate(filter, {
    $set: { deletionPending: true }, $inc: { __v: 1 }
  }, { returnDocument: 'after' });
  if (!spot) return null;

  if (spot.reviews.length) {
    const otherSpots = await Spot.find({ _id: { $ne: spot._id }, reviews: { $in: spot.reviews } })
      .select('reviews').lean();
    const shared = new Set(otherSpots.flatMap(other => other.reviews.map(String)));
    const ownedReviews = spot.reviews.filter(id => !shared.has(String(id)) &&
      (!approved || approved.reviewIds.includes(String(id))));
    if (ownedReviews.length) await Review.deleteMany({ _id: { $in: ownedReviews } });
  }
  let deleted;
  try {
    deleted = await Spot.findOneAndDelete({ ...filter, ...spotVersion(spot) });
  } catch (error) {
    if (spot.images.length) {
      console.error('Check spot and Cloudinary assets after an uncertain spot deletion:',
        String(spot._id), spot.images.map(({ filename }) => filename));
    }
    throw error;
  }
  if (!deleted) return null;

  const failedImages = [];
  for (const image of deleted.images) {
    if (approved && !approved.imageIds.includes(image.filename)) continue;
    if (image.filename && await Spot.exists({ 'images.filename': image.filename })) continue;
    if (!await deleteImages([image])) failedImages.push(image.filename ?? null);
  }
  return { failedImages };
}

async function removeReview(spotId, reviewFilter) {
  await Review.deleteOne(reviewFilter);
  const unlink = () => Spot.updateOne({ _id: spotId, reviews: reviewFilter._id, deletionPending: { $ne: true } }, {
    $pull: { reviews: reviewFilter._id }, $inc: { __v: 1 }
  });
  try {
    await unlink();
  } catch {
    // The filter makes it safe to retry if the first update was committed.
    try {
      await unlink();
    } catch (error) {
      console.error('Check spot review reference after failed unlink:', String(spotId), String(reviewFilter._id));
      throw error;
    }
  }
}

module.exports = { spotVersion, removeSpot, removeReview };
