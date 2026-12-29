require('dotenv').config();
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const Joi = require('joi');
const sharp = require('sharp');
const mongoose = require('mongoose');
const Spot = require('../models/spot');
const { maxImages } = require('../spot-images');
const { safeHttpsUrl, imageUrl } = require('../spot-photos');
const manifest = require('../data/photo_manifest.json');
const initialSpots = require('../data/fishspot_initial_spots_coordinates.json');

const text = max => Joi.string().trim().max(max).required();
const externalText = max => Joi.when('photoOrigin', {
  is: 'operator', then: Joi.forbidden(), otherwise: text(max)
});
const approvedRow = Joi.object({
  externalId: text(200).pattern(/^[a-z0-9]+(?:-[a-z0-9]+)+$/),
  file: text(230),
  approved: Joi.boolean().valid(true).required(),
  reviewStatus: Joi.string().valid('approved').required(),
  subjectType: Joi.string().valid('actual', 'surrounding', 'wide_surrounding').required(),
  author: text(300),
  photoOrigin: Joi.string().valid('operator'),
  sourcePageUrl: externalText(2048),
  license: externalText(40),
  licenseUrl: externalText(2048),
  photographedAt: Joi.when('photoOrigin', {
    is: 'operator',
    then: Joi.string().pattern(/^\d{4}-(?:0[1-9]|1[0-2])$/u).required(),
    otherwise: Joi.string().trim().max(50).allow('', null)
  }),
  modification: text(1000),
  licenseCheckedAt: text(10).pattern(/^\d{4}-\d{2}-\d{2}$/u),
  creditRequired: Joi.boolean().required(),
  attribution: Joi.string().trim().max(4000).allow('').required(),
  sha256: Joi.string().pattern(/^[a-f0-9]{64}$/u).required(),
  width: Joi.number().integer().min(1).max(1600).required(),
  height: Joi.number().integer().min(1).max(1600).required()
}).required();

function validDay(day) {
  const date = new Date(day + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

function validPhotoDate(value) {
  if (!value) return true;
  if (/^\d{4}(?:-(?:0[1-9]|1[0-2]))?$/u.test(value)) return true;
  return /^\d{4}-\d{2}-\d{2}(?:[ T](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?)?$/u.test(value) && validDay(value.slice(0, 10));
}

function matchesLicense(name, value) {
  const url = safeHttpsUrl(value);
  if (url?.hostname !== 'creativecommons.org' || url.search || url.hash) return false;
  const licensePath = url.pathname.replace(/\/(?:deed\.[a-z-]+)?$/u, '');
  if (name === 'CC0') return licensePath === '/publicdomain/zero/1.0';
  const license = /^CC (BY|BY-SA) (2\.0|2\.5|3\.0|4\.0)$/u.exec(name);
  return !!license && licensePath === `/licenses/${license[1].toLowerCase()}/${license[2]}`;
}

async function readApprovedPhotos(root, entries, counts) {
  const officialIds = new Set(initialSpots.filter(spot => spot.sourceType === 'official').map(spot => spot.externalId));
  const seen = new Set();
  const photos = [];
  for (const [index, entry] of entries.entries()) {
    if (entry?.approved !== true || entry.reviewStatus !== 'approved') {
      counts.skipped++;
      continue;
    }
    try {
      const { error, value } = approvedRow.validate(entry, { convert: false, abortEarly: false });
      if (error) throw new Error(error.details.map(detail => detail.path.join('.')).join(', '));
      const { externalId, file, approved, reviewStatus, width, height, ...metadata } = value;
      if (metadata.subjectType === 'wide_surrounding') {
        counts.skipped++;
        continue;
      }
      if (seen.has(externalId) || !officialIds.has(externalId)) throw new Error('公式IDの重複または対象外');
      seen.add(externalId);
      const operatorPhoto = metadata.photoOrigin === 'operator';
      if (operatorPhoto
        ? metadata.subjectType !== 'actual' || !metadata.creditRequired || !metadata.attribution
        : !safeHttpsUrl(metadata.sourcePageUrl) || !matchesLicense(metadata.license, metadata.licenseUrl) ||
          (metadata.license !== 'CC0' && (!metadata.creditRequired || !metadata.attribution))) {
        throw new Error('出典・ライセンス・クレジットを確認してください');
      }
      if (!validDay(metadata.licenseCheckedAt) || !validPhotoDate(metadata.photographedAt)) {
        throw new Error('確認日または撮影日が不正');
      }
      if (file !== `images/${externalId}.webp`) throw new Error('画像パスが不正');
      const expectedPath = path.join(root, file);
      const source = await fs.realpath(expectedPath);
      const stat = await fs.stat(source);
      if (source !== expectedPath || !stat.isFile() || stat.size > 5 * 1024 * 1024) {
        throw new Error('画像は素材フォルダ内の5 MiB以下のファイルが必要');
      }
      const buffer = await fs.readFile(source);
      if (createHash('sha256').update(buffer).digest('hex') !== metadata.sha256) throw new Error('画像の照合値が不一致');
      const info = await sharp(buffer, { limitInputPixels: 1600 * 1600, failOn: 'warning' }).metadata();
      if (info.format !== 'webp' || info.width !== width || info.height !== height ||
          (info.pages ?? 1) !== 1 || info.exif || info.iptc || info.xmp) {
        throw new Error('WebPの寸法・形式・メタデータを確認してください');
      }
      photos.push({ externalId, metadata, buffer });
    } catch (error) {
      const reason = error.code ? '画像ファイルを確認してください' : error.message;
      console.error(`行 ${index + 1}: ${reason}`);
      counts.errors++;
    }
  }
  return photos;
}

async function planPhotos(photos, counts) {
  const spots = await Spot.find({
    sourceType: 'official', externalId: { $in: photos.map(photo => photo.externalId) }
  }).select('externalId images deletionPending __v').lean();
  const matches = Map.groupBy(spots, spot => spot.externalId);
  return photos.flatMap(photo => {
    const rows = matches.get(photo.externalId) ?? [];
    const [spot] = rows;
    if (rows.length === 1 && !spot.deletionPending) {
      const images = spot.images ?? [];
      const registered = images.find(image => image.officialPhoto?.sha256 === photo.metadata.sha256);
      if (registered && isDeepStrictEqual(registered.officialPhoto, photo.metadata)) {
        counts.skipped++;
        return [];
      }
      if (!images.some(image => image.officialPhoto) && images.length < maxImages) return [{ ...photo, spot }];
    }
    console.error(`${photo.externalId}: 登録先の公式スポット・既存公式画像・画像枠を確認してください。`);
    counts.errors++;
    return [];
  });
}

async function attachPhoto({ externalId, metadata, buffer, spot }) {
  const { uploadImages, deleteImages, recoverImagesAfterWriteError } = require('../cloudinary');
  const uploaded = await uploadImages([{ buffer }]);
  if (!imageUrl(uploaded[0].url)) {
    await deleteImages(uploaded);
    throw new Error('Invalid delivery URL');
  }
  let result;
  try {
    result = await Spot.updateOne({
      _id: spot._id, sourceType: 'official', externalId,
      deletionPending: { $ne: true }, __v: spot.__v ?? { $exists: false },
      'images.officialPhoto': { $exists: false },
      [`images.${maxImages - 1}`]: { $exists: false }
    }, { $push: { images: { ...uploaded[0], officialPhoto: metadata } }, $inc: { __v: 1 } });
  } catch (error) {
    await recoverImagesAfterWriteError(error, spot._id, uploaded);
    throw error;
  }
  if (!result.matchedCount) {
    await deleteImages(uploaded);
    throw new Error('Spot changed since planning');
  }
}

function localMongoUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'mongodb:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
      && url.pathname.length > 1 && process.env.NODE_ENV !== 'production';
  } catch {
    return false;
  }
}

async function run(args, counts) {
  const [mode, ...rest] = args;
  const apply = mode === '--apply';
  const [target, source, scope] = apply ? rest : [undefined, ...rest];
  if (!source || (apply ? rest.length !== 2 : mode !== '--dry-run' || rest.length > 2 || (scope && scope !== '--files-only'))) {
    throw new Error('使い方: --dry-run <素材フォルダ> [--files-only] または --apply <DB名> <素材フォルダ>');
  }

  const photos = await readApprovedPhotos(await fs.realpath(source), manifest, counts);
  if (counts.errors) return;
  if (scope === '--files-only') {
    console.log('ファイルのみ検証しました。DBの紐付け・既存画像は未確認です。');
    counts.registered = photos.length;
    return;
  }
  if (!localMongoUrl(process.env.DB_URL)) throw new Error('ローカル開発DBの DB_URL を指定してください。');
  await mongoose.connect(process.env.DB_URL, {
    autoCreate: false, autoIndex: false, directConnection: true, serverSelectionTimeoutMS: 5000
  });
  const name = mongoose.connection.name;
  if (apply && name !== target) throw new Error('指定したDB名が接続先と一致しません。');
  console.log(`${mode}: ${name}`);
  const plan = await planPhotos(photos, counts);
  if (counts.errors) return;
  if (!apply) {
    counts.registered = plan.length;
    return;
  }
  for (const photo of plan) {
    try {
      await attachPhoto(photo);
      counts.registered++;
    } catch {
      console.error(`${photo.externalId}: 画像登録を確定できません。再実行前にDBと画像を確認してください。`);
      counts.errors++;
      return;
    }
  }
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const counts = { registered: 0, skipped: 0, errors: 0 };
  run(args, counts).catch(error => {
    console.error(error.name === 'Error' && !error.code ? error.message : '素材フォルダまたは開発DBへの接続を確認してください。');
    counts.errors++;
  }).finally(async () => {
    await mongoose.disconnect();
    const label = args[0] === '--apply' ? '登録' : '登録予定';
    console.log(`${label}: ${counts.registered}件、スキップ: ${counts.skipped}件、エラー: ${counts.errors}件`);
    if (counts.errors) process.exitCode = 1;
  });
}

module.exports = { readApprovedPhotos, planPhotos, attachPhoto };
