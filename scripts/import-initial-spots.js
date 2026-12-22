require('dotenv').config();
const fs = require('node:fs/promises');
const path = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const Joi = require('joi');
const mongoose = require('mongoose');
const Spot = require('../models/spot');
const { prefectures, spotTypes } = require('../spot-fields');
const { coordinates, fishSpecies } = require('../validation');

const defaultFile = path.join(__dirname, '../data/fishspot_initial_spots_coordinates.json');
const typeCodes = new Map(Object.entries(spotTypes).map(([code, label]) => [label, code]));
const nonempty = max => Joi.string().trim().min(1).max(max).required();
const emptyText = max => Joi.string().trim().max(max).allow('');
const rowSchema = Joi.object({
  externalId: nonempty(200),
  sourceType: Joi.string().valid('official').required(),
  sourceUrl: nonempty(2048),
  verifiedAt: Joi.date().iso().required(),
  verificationStatus: Joi.string().valid('verified', 'unverified').required(),
  title: nonempty(100),
  location: nonempty(200),
  description: nonempty(2000),
  prefecture: Joi.string().valid(...prefectures).required(),
  spotType: Joi.string().valid(...Object.keys(spotTypes), ...typeCodes.keys()).required(),
  geometry: Joi.object({ type: Joi.string().valid('Point').required(), coordinates }).required(),
  fishSpecies,
  fee: emptyText(300),
  openingHours: emptyText(300),
  parking: Joi.string(),
  toilet: Joi.string(),
  fishingStatus: Joi.string(),
  rules: emptyText(2000),
  images: Joi.array().length(0),
  reviews: Joi.array().length(0)
}).required();

async function readRows(file, totals) {
  const input = JSON.parse(await fs.readFile(file, 'utf8'));
  if (!Array.isArray(input) || !input.length) throw new Error('Expected a nonempty array');

  const rows = [];
  const seen = new Set();
  for (const [index, entry] of input.entries()) {
    const id = typeof entry?.externalId === 'string' ? entry.externalId.trim().slice(0, 200) : '';
    const label = `行 ${index + 1}${id ? ' ' + JSON.stringify(id) : ''}`;
    const { value, error } = rowSchema.validate(entry, { abortEarly: false });
    const invalidFields = error ? error.details.map(detail => detail.path.join('.') || 'レコード') : [];
    if (id && seen.has(id)) invalidFields.push('externalId（ファイル内重複）');
    if (id) seen.add(id);

    if (invalidFields.length) {
      console.error(`${label}: ${[...new Set(invalidFields)].join(', ')}`);
      totals.errors++;
      continue;
    }
    const { images, reviews, ...fields } = value;
    fields.spotType = typeCodes.get(fields.spotType) ?? fields.spotType;
    try {
      const spot = new Spot(fields);
      await spot.validate();
      rows.push(fields);
    } catch (failure) {
      console.error(`${label}: ${Object.keys(failure.errors ?? {}).join(', ') || 'モデル検証失敗'}`);
      totals.errors++;
    }
  }
  return rows;
}

async function planImport(rows, totals) {
  const collection = Spot.collection;
  const existing = await collection.find({ externalId: { $in: rows.map(row => row.externalId) } }).toArray();
  const byExternalId = Map.groupBy(existing, spot => spot.externalId);
  const plan = [];

  for (const row of rows) {
    const matches = byExternalId.get(row.externalId) ?? [];
    const [previous] = matches;
    if (matches.length > 1 || (previous && (previous.sourceType !== 'official' || previous.deletionPending))) {
      console.error(`${JSON.stringify(row.externalId)}: 登録元・重複・削除処理中の状態を確認してください。`);
      totals.errors++;
      continue;
    }
    if (!previous) {
      plan.push({ kind: 'created', row });
      continue;
    }
    const candidate = Spot.hydrate(previous);
    candidate.set(row);
    try {
      await candidate.validate();
    } catch (error) {
      console.error(`${JSON.stringify(row.externalId)}: ${Object.keys(error.errors ?? {}).join(', ') || '更新後のモデル検証失敗'}`);
      totals.errors++;
      continue;
    }
    const normalized = candidate.toObject();
    const changed = Object.fromEntries(Object.keys(row)
      .filter(key => !isDeepStrictEqual(normalized[key], previous[key]))
      .map(key => [key, normalized[key]]));
    plan.push({ kind: Object.keys(changed).length ? 'updated' : 'unchanged', row, previous, changed });
  }
  return plan;
}

async function run(totals) {
  const [mode = '--dry-run', ...args] = process.argv.slice(2);
  const apply = mode === '--apply';
  if ((!apply && (mode !== '--dry-run' || args.length > 1)) || (apply && (args.length < 1 || args.length > 2))) {
    console.error('使い方: --dry-run [JSONファイル] または --apply <DB名> [JSONファイル]');
    totals.errors++;
    return;
  }
  const [target, file = defaultFile] = apply ? args : [undefined, ...args];
  const rows = await readRows(file, totals);
  if (totals.errors) return;
  if (!process.env.DB_URL) {
    console.error('DB_URL を指定してください。');
    totals.errors++;
    return;
  }

  await mongoose.connect(process.env.DB_URL, { autoIndex: false, autoCreate: false });
  const dbName = mongoose.connection.name;
  if (apply && target !== dbName) {
    console.error('指定したDB名が接続先と一致しません。');
    totals.errors++;
    return;
  }
  console.log(`${mode}: ${dbName}`);
  const plan = await planImport(rows, totals);
  if (totals.errors) return;
  if (apply) await Spot.createIndexes();

  for (const { kind, row, previous, changed } of plan) {
    try {
      if (apply && kind === 'created') await Spot.create(row);
      if (apply && kind === 'updated') {
        const result = await Spot.collection.updateOne({
          _id: previous._id, externalId: row.externalId, sourceType: 'official',
          deletionPending: { $ne: true }, __v: previous.__v ?? { $exists: false }
        }, { $set: { ...changed, updatedAt: new Date() }, $inc: { __v: 1 } });
        if (!result.matchedCount) throw new Error('Spot changed after validation');
      }
      totals[kind]++;
    } catch (error) {
      console.error(`${JSON.stringify(row.externalId)}: 書き込みを確定できませんでした。処理を停止し、再実行前に dry-run で確認してください。`);
      totals.errors++;
      return;
    }
  }
}

const totals = { created: 0, updated: 0, unchanged: 0, errors: 0 };
run(totals).catch(() => {
  console.error('取り込みを開始または継続できません。JSON・DB接続・公式IDの索引を確認してください。');
  totals.errors++;
}).finally(async () => {
  console.log(`新規登録: ${totals.created}件、更新: ${totals.updated}件、変更なし: ${totals.unchanged}件、エラー: ${totals.errors}件`);
  if (totals.errors) process.exitCode = 1;
  await mongoose.disconnect();
});
