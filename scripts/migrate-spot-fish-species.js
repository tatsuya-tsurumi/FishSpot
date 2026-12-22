require('dotenv').config();
const mongoose = require('mongoose');
const { fishSpecies } = require('../validation');
const { fishes } = require('../seeds/seedsHelpers');

// These spellings are used only to recognize unambiguous legacy data.
// Compare kana for recognition; preserve the recorded spelling in the migrated value.
function kana(name) {
  return name.replace(/[ァ-ヶ]/g, char => String.fromCharCode(char.charCodeAt(0) - 0x60));
}

const knownNames = new Set([
  ...fishes.flatMap(list => list.split('、')),
  'アジ', 'サバ', 'イワシ', 'メバル', 'カサゴ', 'マダイ', 'クロダイ', 'シーバス', 'キス', 'ヒラメ', 'イカ'
].map(kana));

function migrationPlan(spot) {
  if (spot.deletionPending) return { reason: '削除処理中' };
  if (typeof spot.aim !== 'string') return { reason: '旧データが文字列以外' };
  const old = fishSpecies.validate(spot.aim.split(/[、,，]/u));
  if (old.error) return { reason: '旧データが件数・文字数の上限外' };
  const current = fishSpecies.validate(Object.hasOwn(spot, 'fishSpecies') ? spot.fishSpecies : []);
  if (current.error) return { reason: '既存の魚種配列が不正' };

  const sameNames = old.value.length === current.value.length &&
    old.value.every(name => current.value.includes(name));
  if (current.value.length) {
    if (!old.value.length && spot.aim.trim()) return { reason: '旧データの内容を確認' };
    if (old.value.length && !sameNames) return { reason: '既存の魚種配列と不一致' };
    return { value: current.value };
  }
  if (spot.aim.trim() && (!old.value.length || !old.value.every(name => knownNames.has(kana(name))))) {
    return { reason: '魚種名を自動で識別できない旧データ' };
  }
  return { value: old.value };
}

async function run() {
  const [mode = '--dry-run', target, ...extra] = process.argv.slice(2);
  const apply = mode === '--apply';
  if (extra.length || (!apply && (mode !== '--dry-run' || target)) || (apply && !target) || !process.env.DB_URL) {
    throw new Error('DB_URL と --dry-run または --apply <DB名> を指定してください。');
  }

  await mongoose.connect(process.env.DB_URL, { autoIndex: false, autoCreate: false });
  const dbName = mongoose.connection.name;
  if (apply && target !== dbName) throw new Error('指定したDB名がDB_URLの接続先と一致しません。');
  console.log(`${mode}: ${dbName}`);
  const collection = mongoose.connection.db.collection('spots');
  const cursor = collection.find({ aim: { $exists: true } }, {
    projection: { aim: 1, fishSpecies: 1, deletionPending: 1, __v: 1 }
  });

  let converted = 0;
  let review = 0;
  for await (const spot of cursor) {
    const plan = migrationPlan(spot);
    if (plan.reason) {
      console.log(`${spot._id}: 要確認（${plan.reason}）`);
      review++;
      continue;
    }
    if (apply) {
      const result = await collection.updateOne({
        _id: spot._id, aim: spot.aim, deletionPending: { $ne: true },
        fishSpecies: Object.hasOwn(spot, 'fishSpecies') ? { $eq: spot.fishSpecies } : { $exists: false },
        __v: spot.__v ?? { $exists: false }
      }, {
        $set: { fishSpecies: plan.value }, $unset: { aim: '' }, $inc: { __v: 1 }
      });
      if (!result.modifiedCount) {
        console.log(`${spot._id}: 要確認（読み取り後に変更されたためスキップ）`);
        review++;
        continue;
      }
    }
    converted++;
  }
  console.log(`${apply ? '変更済み' : '変更予定'}: ${converted}件、要確認: ${review}件`);
}

run().catch(error => {
  // Connection and driver errors can include infrastructure details.
  console.error(error.name === 'Error' ? error.message : '移行処理に失敗しました。接続先と実行結果を確認してください。');
  process.exitCode = 1;
}).finally(() => mongoose.disconnect());
