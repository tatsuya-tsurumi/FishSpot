require('dotenv').config();
const mongoose = require('mongoose');
const Joi = require('joi');
const Report = require('../models/report');
const Spot = require('../models/spot');
const Review = require('../models/review');
const reasons = require('../report-reasons');

const statuses = { resolve: 'resolved', dismiss: 'dismissed' };
const limit = 50;
const noteSchema = Joi.string().trim().min(1).max(1000).required();

class CommandError extends Error {}

function parseArgs([command, id, rawNote, ...extra]) {
  if (command === 'list' && id === undefined) return { command };
  if (command === 'show' && mongoose.isObjectIdOrHexString(id) && rawNote === undefined) return { command, id };
  if (Object.hasOwn(statuses, command) && mongoose.isObjectIdOrHexString(id) && !extra.length) {
    const { value: note, error } = noteSchema.validate(rawNote);
    if (!error) return { command, id, note, status: statuses[command] };
  }
  throw new CommandError('使い方: list | show <報告ID> | resolve <報告ID> "対応内容" | dismiss <報告ID> "理由"（1〜1,000文字）');
}

function print(value) {
  // JSON renders C0 controls as escapes. Also escape C1, bidi controls and special newlines.
  console.log(JSON.stringify(value, null, 2).replace(/[\u007f-\u009f\p{Cf}\u2028\u2029]/gu,
    ch => ch.split('').map(unit => '\\u' + unit.charCodeAt(0).toString(16).padStart(4, '0')).join('')));
}

async function display(records, detail = false) {
  const reviews = records.filter(r => r.targetType === 'review').map(r => r.targetId);
  const [spots, reviewRecords] = await Promise.all([
    Spot.find({ _id: { $in: records.map(r => r.spotId) } }).select('title reviews').lean(),
    Review.find({ _id: { $in: reviews } }).select(detail ? 'body rating' : '_id').lean()
  ]);
  const bySpot = new Map(spots.map(spot => [String(spot._id), spot]));
  const byReview = new Map(reviewRecords.map(review => [String(review._id), review]));

  return records.map(report => {
    const spot = bySpot.get(String(report.spotId));
    const review = spot?.reviews?.some(id => id.equals(report.targetId)) && byReview.get(String(report.targetId));
    const result = {
      id: String(report._id), createdAt: report.createdAt, targetType: report.targetType,
      targetId: String(report.targetId), spotId: String(report.spotId),
      spot: spot ? spot.title : '削除済み',
      ...(report.targetType === 'review' && { review: review ? (detail ? { body: review.body, rating: review.rating } : '登録済み') : '削除済み' }),
      reason: reasons[report.targetType]?.[report.reason] ?? report.reason, status: report.status
    };
    return detail ? { ...result, description: report.description, resolutionNote: report.resolutionNote, resolvedAt: report.resolvedAt } : result;
  });
}

async function run() {
  const args = parseArgs(process.argv.slice(2));
  if (!process.env.DB_URL) throw new CommandError('対象環境の DB_URL を設定してください。');
  if (args.status && !process.env.FISHSPOT_REPORTS_DB) {
    throw new CommandError('更新前に list で接続先を確認し、FISHSPOT_REPORTS_DB にDB名を指定してください。');
  }
  await mongoose.connect(process.env.DB_URL, { autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 5000 });
  const database = mongoose.connection.name;
  if (args.status && database !== process.env.FISHSPOT_REPORTS_DB) throw new CommandError('指定したDB名が接続先と一致しません。');

  if (args.command === 'list') {
    const results = await Report.find({ status: 'open' }).sort({ createdAt: 1, _id: 1 }).limit(limit).lean();
    print({ database, limit, reports: await display(results) });
  } else if (args.command === 'show') {
    const result = await Report.findById(args.id).lean();
    if (!result) throw new CommandError('報告が見つかりませんでした。');
    const [report] = await display([result], true);
    print({ database, report });
  } else {
    const result = await Report.updateOne({ _id: args.id, status: 'open' }, {
      $set: { status: args.status, resolutionNote: args.note, resolvedAt: new Date() }
    }, { runValidators: true });
    if (!result.matchedCount) throw new CommandError('該当する未対応の報告がありません。');
    print({ database, id: args.id, status: args.status });
  }
}

run().catch(error => {
  console.error(error instanceof CommandError ? error.message : '報告の処理に失敗しました。接続先と権限を確認してください。');
  process.exitCode = 1;
}).finally(() => mongoose.disconnect());
