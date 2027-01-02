const { createHash } = require('node:crypto');
const { Types, connection } = require('mongoose');
const Joi = require('joi');
const Report = require('./models/report');
const Spot = require('./models/spot');
const Review = require('./models/review');
const User = require('./models/user');
const AccountDeletion = require('./models/account-deletion');
const { fishingStatuses, userSources } = require('./spot-fields');
const { spotVersion, removeSpot, removeReview } = require('./content-deletion');

const correctable = Joi.object({
  description: Joi.string().trim().min(1).max(2000),
  rules: Joi.string().trim().min(1).max(2000),
  fishingStatus: Joi.string().valid(...fishingStatuses)
}).min(1).required();
const unsettled = ['running', 'check-required'];
const noUnsettledAction = { moderation: { $not: { $elemMatch: { outcome: { $in: unsettled } } } } };

class ModerationError extends Error {}

async function preview(reportId, action, correction) {
  if (!Report.moderationActions.includes(action)) throw new ModerationError('未対応の措置です。');
  const report = await Report.findOne({ _id: reportId, status: 'open', ...noUnsettledAction }).lean();
  if (!report) throw new ModerationError('措置を実施できる未対応の報告が見つかりません。');
  const spot = await Spot.findById(report.spotId).select('title location description rules fishingStatus sourceType externalId author images.filename reviews deletionPending updatedAt __v').lean();
  if (!spot || spot.deletionPending) throw new ModerationError('掲載対象が存在しないか削除処理中です。');
  const spotReport = report.targetType === 'spot' && report.targetId.equals(spot._id);
  const reviews = spot.reviews ?? [];
  const images = spot.images ?? [];
  let review;
  if (report.targetType === 'review' && reviews.some(id => id.equals(report.targetId))) {
    review = await Review.findById(report.targetId).select('author body rating').lean();
  }
  if (!spotReport && !review) throw new ModerationError('通報と掲載対象の関連を確認できません。');

  const target = { reportId, action, spotId: String(spot._id), title: spot.title, location: spot.location };
  let account;
  if (action === 'delete-spot') {
    if (!spotReport || !userSources.includes(spot.sourceType ?? null) || spot.externalId) {
      throw new ModerationError('通報された利用者投稿だけを削除できます。');
    }
    const filenames = images.map(image => image.filename).filter(Boolean);
    const shared = await Spot.find({ _id: { $ne: spot._id }, $or: [
      { reviews: { $in: reviews } }, { 'images.filename': { $in: filenames } }
    ] }).select('reviews images.filename').lean();
    const sharedReviews = new Set(shared.flatMap(other => (other.reviews ?? []).map(String)));
    const sharedImages = new Set(shared.flatMap(other => (other.images ?? []).map(image => image.filename)));
    target.objectId = String(spot._id);
    target.reviewIds = reviews.map(String).filter(id => !sharedReviews.has(id));
    target.retainedReviewIds = reviews.map(String).filter(id => sharedReviews.has(id));
    target.imageIds = filenames.filter(id => !sharedImages.has(id));
    target.retainedImageIds = filenames.filter(id => sharedImages.has(id));
    const folder = process.env.NODE_ENV === 'production' ? 'fishspot-production' : 'fishspot-dev';
    const pattern = new RegExp('^' + folder + '/[A-Za-z0-9_-]+$');
    if (filenames.length !== images.length || target.imageIds.some(id => !pattern.test(id))) {
      throw new ModerationError('画像に現在の環境で安全に削除できない参照があります。別途照合してください。');
    }
  } else if (action === 'delete-review') {
    if (!review) throw new ModerationError('通報されたレビューだけを削除できます。');
    if (await Spot.exists({ _id: { $ne: spot._id }, reviews: review._id })) {
      throw new ModerationError('同じレビューが複数の釣り場から参照されています。');
    }
    target.objectId = String(review._id);
    target.review = { body: review.body, rating: review.rating };
  } else if (action === 'correct-spot') {
    if (!spotReport) throw new ModerationError('通報された釣り場だけを訂正できます。');
    const { error, value } = correctable.validate(correction, { convert: true });
    if (error) throw new ModerationError('訂正は説明、注意事項、釣り可否だけを指定してください。');
    const changes = Object.fromEntries(Object.entries(value).filter(([key, val]) => spot[key] !== val));
    if (!Object.keys(changes).length) throw new ModerationError('訂正による変更がありません。');
    target.objectId = String(spot._id);
    target.before = Object.fromEntries(Object.keys(changes).map(key => [key, spot[key] ?? null]));
    target.after = changes;
  } else {
    const author = review ? review.author : spot.author;
    if (!author || (!review && !userSources.includes(spot.sourceType ?? null))) {
      throw new ModerationError('通報対象の利用者アカウントを特定できません。');
    }
    account = await User.findById(author).select('authVersion restrictedAt').lean();
    if (!account || account.restrictedAt || await AccountDeletion.exists({ _id: author })) {
      throw new ModerationError('対象アカウントが存在しないか、制限済みまたは退会処理中です。');
    }
    target.objectId = String(account._id);
    target.invalidateSessions = true;
  }

  const { srvHost, hosts } = connection.getClient().options;
  const endpoint = srvHost ?? hosts.map(String).sort().join(',');
  const snapshot = JSON.stringify({ endpoint, database: connection.name, target, spot, review, account });
  const approval = createHash('sha256').update(snapshot).digest('hex');
  return { target, approval, spot, review, account };
}

async function apply(reportId, action, correction, approval, reason) {
  const plan = await preview(reportId, action, correction);
  if (plan.approval !== approval) throw new ModerationError('措置確認後に対象または変更内容が変わりました。');

  const { spot, review, account, target } = plan;
  const id = new Types.ObjectId();
  const startedAt = new Date();
  const reservation = await Report.updateOne({ _id: reportId, status: 'open', ...noUnsettledAction }, {
    $push: { moderation: { _id: id, action, objectId: target.objectId, startedAt, reason,
      outcome: 'running', reviewIds: target.reviewIds, imageIds: target.imageIds, corrected: target.after } }
  }, { runValidators: true });
  if (reservation.matchedCount !== 1) throw new ModerationError('別の運営者操作が実行中です。');

  let outcome = 'check-required';
  try {
    if (action === 'delete-spot') {
      const result = await removeSpot({ ...spotVersion(spot), sourceType: { $in: userSources }, externalId: null }, target);
      if (result && !result.failedImages.length) outcome = 'applied';
    } else if (action === 'delete-review') {
      await removeReview(spot._id, { _id: review._id, author: review.author ?? null });
      if (!await Review.exists({ _id: review._id }) && !await Spot.exists({ reviews: review._id })) outcome = 'applied';
    } else if (action === 'correct-spot') {
      const result = await Spot.updateOne({ ...spotVersion(spot), deletionPending: { $ne: true } },
        { $set: target.after, $inc: { __v: 1 } }, { runValidators: true });
      if (result.matchedCount === 1) outcome = 'applied';
    } else {
      const version = account.authVersion ?? 0;
      const result = await User.updateOne(User.sessionFilter({ id: account._id, version }), {
        $set: { restrictedAt: startedAt, authVersion: version + 1 }
      }, { runValidators: true });
      if (result.matchedCount === 1) outcome = 'applied';
    }
  } catch {
    // Preserve a reconciliation record even when a DB response is uncertain.
  } finally {
    const result = await Report.updateOne({ _id: reportId,
      moderation: { $elemMatch: { _id: id, outcome: 'running' } } }, {
      $set: { 'moderation.$.outcome': outcome, 'moderation.$.finishedAt': new Date() }
    }, { runValidators: true });
    if (result.matchedCount !== 1) throw new ModerationError('措置結果を記録できませんでした。実データを確認してください。');
  }
  return { id: String(id), action, objectId: target.objectId, outcome };
}

async function recordCheck(reportId, actionId, outcome, note) {
  const result = await Report.updateOne({ _id: reportId, status: 'open',
    moderation: { $elemMatch: { _id: actionId, outcome: { $in: unsettled } } } }, {
    $set: { 'moderation.$.outcome': outcome, 'moderation.$.checkedAt': new Date(), 'moderation.$.checkNote': note }
  }, { runValidators: true });
  if (result.matchedCount !== 1) throw new ModerationError('照合待ちの措置が見つかりません。');
}

module.exports = { ModerationError, preview, apply, recordCheck, noUnsettledAction };
