const AccountDeletion = require('./models/account-deletion');
const User = require('./models/user');
const Spot = require('./models/spot');
const { userSources } = require('./spot-fields');
const Review = require('./models/review');
const { deleteImages } = require('./cloudinary');
const { removeUserSessions } = require('./session-store');

const retentionMs = 35 * 24 * 60 * 60 * 1000;

async function requestDeletion(userId) {
  await AccountDeletion.updateOne({ _id: userId }, {
    $setOnInsert: { requestedAt: new Date() }
  }, { upsert: true });
}

async function processDeletion(userId, store) {
  const pending = { _id: userId, completedAt: { $exists: false } };
  if (!await AccountDeletion.exists(pending)) return false;

  // Keep the exact review and image IDs before any destructive write.
  // Legacy records have no sourceType. Official imports are never selected.
  const owned = { author: userId, sourceType: { $in: userSources } };
  await Spot.updateMany(owned, { $set: { deletionPending: true } });
  const spots = await Spot.find(owned).select('reviews images.filename').lean();
  const authored = await Review.find({ author: userId }).distinct('_id');
  const record = await AccountDeletion.findOneAndUpdate(pending, {
    $addToSet: {
      reviewIds: { $each: [...authored, ...spots.flatMap(spot => spot.reviews ?? [])] },
      imageIds: { $each: spots.flatMap(spot => (spot.images ?? []).map(image => image.filename)).filter(Boolean) }
    }
  }, { returnDocument: 'after' }).lean();
  if (!record) return false;

  const reviewIds = record.reviewIds ?? [];
  if (reviewIds.length) {
    await Review.deleteMany({ _id: { $in: reviewIds } });
    await Spot.updateMany({ reviews: { $in: reviewIds } }, {
      $pull: { reviews: { $in: reviewIds } }, $inc: { __v: 1 }
    });
  }
  await Spot.deleteMany(owned);
  // If old data links a retained record to this user, keep the record and remove
  // only the now-obsolete author reference.
  await Spot.updateMany({ author: userId }, { $unset: { author: '' }, $inc: { __v: 1 } });

  let allImagesHandled = true;
  for (const filename of record.imageIds ?? []) {
    const stillReferenced = await Spot.exists({ 'images.filename': filename });
    if (!stillReferenced && !await deleteImages([{ filename }], { logFailures: false })) {
      allImagesHandled = false;
      continue;
    }
    await AccountDeletion.updateOne(pending, { $pull: { imageIds: filename } });
  }
  if (!allImagesHandled) return false;

  const user = await User.findById(userId).select('username').lean();
  if (user) {
    await removeUserSessions(store, user);
    await User.deleteOne({ _id: userId });
  }
  const completedAt = new Date();
  await AccountDeletion.updateOne(pending, {
    $set: { completedAt, expiresAt: new Date(completedAt.getTime() + retentionMs) },
    $unset: { reviewIds: '', imageIds: '' }
  });
  return true;
}

module.exports = { requestDeletion, processDeletion };
