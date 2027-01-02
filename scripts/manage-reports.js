require('dotenv').config();
const { readFile, stat } = require('node:fs/promises');
const mongoose = require('mongoose');
const Joi = require('joi');
const Report = require('../models/report');
const Spot = require('../models/spot');
const Review = require('../models/review');
const reasons = require('../report-reasons');
const { ModerationError, preview, apply, recordCheck, noUnsettledAction } = require('../report-moderation');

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
  if (command === 'record-check' && mongoose.isObjectIdOrHexString(id) && mongoose.isObjectIdOrHexString(rawNote) &&
      extra.length === 2 && ['applied', 'not-applied'].includes(extra[0]) && extra[1] === '--confirm') {
    return { command, id, actionId: rawNote, outcome: extra[0] };
  }
  if (mongoose.isObjectIdOrHexString(id) && Report.moderationActions.includes(rawNote)) {
    const correctionRequired = rawNote === 'correct-spot';
    const correctionPath = correctionRequired ? extra.shift() : undefined;
    if (!correctionRequired || correctionPath) {
      if (command === 'preview' && !extra.length) return { command, id, action: rawNote, correctionPath };
      if (command === 'apply' && extra.length === 2 && extra[0] === '--approve' && /^[a-f0-9]{64}$/u.test(extra[1])) {
        return { command, id, action: rawNote, correctionPath, approval: extra[1] };
      }
    }
  }
  throw new CommandError('使い方: list | show <報告ID> | resolve/dismiss <報告ID> "理由" | preview <報告ID> <措置> [訂正JSON] | apply <報告ID> <措置> [訂正JSON] --approve <確認値> | record-check <報告ID> <措置ID> <applied|not-applied> --confirm（apply/record-checkの理由は標準入力）');
}

async function readCorrection(filename) {
  if (!filename) return undefined;
  try {
    const info = await stat(filename);
    if (!info.isFile() || info.size > 32768) throw new Error();
    return JSON.parse(await readFile(filename, 'utf8'));
  } catch {
    throw new CommandError('訂正内容のJSONファイルを読み取れません。');
  }
}

async function readReason() {
  process.stdin.setEncoding('utf8');
  let input = '';
  for await (const chunk of process.stdin) {
    input += chunk;
    if (input.length > 1100) throw new CommandError('理由を1〜1,000文字で入力してください。');
  }
  const { value, error } = noteSchema.validate(input);
  if (error) throw new CommandError('理由を1〜1,000文字で入力してください。');
  return value;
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
    return detail ? { ...result, description: report.description, resolutionNote: report.resolutionNote,
      resolvedAt: report.resolvedAt, moderation: report.moderation } : result;
  });
}

async function run() {
  const args = parseArgs(process.argv.slice(2));
  if (!process.env.DB_URL) throw new CommandError('対象環境の DB_URL を設定してください。');
  const actionWrite = ['apply', 'record-check'].includes(args.command);
  const writes = actionWrite || args.status;
  if (writes && !process.env.FISHSPOT_REPORTS_DB) {
    throw new CommandError('更新前に list で接続先を確認し、FISHSPOT_REPORTS_DB にDB名を指定してください。');
  }
  const correction = await readCorrection(args.correctionPath);
  const reason = actionWrite ? await readReason() : undefined;
  await mongoose.connect(process.env.DB_URL, { autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 5000 });
  const database = mongoose.connection.name;
  if (writes && database !== process.env.FISHSPOT_REPORTS_DB) throw new CommandError('指定したDB名が接続先と一致しません。');
  if (actionWrite && (database === 'fishspot-production') !== (process.env.NODE_ENV === 'production')) {
    throw new CommandError('対象DBと実行環境が一致しません。');
  }
  if (actionWrite && database === 'fishspot-production' && process.env.FISHSPOT_REPORTS_WRITES_PAUSED !== 'confirmed') {
    throw new CommandError('本番サービス停止と書き込み終了を運営者が確認してください。');
  }
  if (args.action === 'delete-spot' && args.command === 'apply' && process.env.NODE_ENV === 'production' &&
      process.env.CLOUDINARY_ASSET_FOLDER !== 'fishspot-production') {
    throw new CommandError('本番画像フォルダが一致しません。');
  }

  if (args.command === 'list') {
    const results = await Report.find({ status: 'open' }).sort({ createdAt: 1, _id: 1 }).limit(limit).lean();
    print({ database, limit, reports: await display(results) });
  } else if (args.command === 'show') {
    const result = await Report.findById(args.id).select('+moderation').lean();
    if (!result) throw new CommandError('報告が見つかりませんでした。');
    const [report] = await display([result], true);
    print({ database, report });
  } else if (args.command === 'preview') {
    const plan = await preview(args.id, args.action, correction);
    print({ database, ...plan.target, approval: plan.approval });
  } else if (args.command === 'apply') {
    const result = await apply(args.id, args.action, correction, args.approval, reason);
    print({ database, reportId: args.id, ...result });
    if (result.outcome !== 'applied') {
      throw new CommandError('措置の一部または結果を確認できません。再実行せず、報告詳細と対象データを照合してください。');
    }
  } else if (args.command === 'record-check') {
    await recordCheck(args.id, args.actionId, args.outcome, reason);
    print({ database, reportId: args.id, actionId: args.actionId, outcome: args.outcome });
  } else {
    const result = await Report.updateOne({ _id: args.id, status: 'open', ...noUnsettledAction }, {
      $set: { status: args.status, resolutionNote: args.note, resolvedAt: new Date() }
    }, { runValidators: true });
    if (!result.matchedCount) throw new CommandError('該当する未対応の報告がありません。');
    print({ database, id: args.id, status: args.status });
  }
}

run().catch(error => {
  console.error(error instanceof CommandError || error instanceof ModerationError ? error.message :
    '報告の処理に失敗しました。接続先と権限を確認し、措置の再実行前に対象データを照合してください。');
  process.exitCode = 1;
}).finally(() => mongoose.disconnect());
