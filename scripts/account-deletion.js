require('dotenv').config();
const mongoose = require('mongoose');
const AccountDeletion = require('../models/account-deletion');
const { createSessionStore } = require('../session-store');
const { processDeletion } = require('../account-deletion');

async function run() {
  const [mode, id, ...extra] = process.argv.slice(2);
  const resume = mode === '--resume' && mongoose.isObjectIdOrHexString(id);
  const replay = mode === '--replay-restored' && !id && process.env.FISHSPOT_ISOLATED_RESTORE === '1';
  if (extra.length || (!resume && !replay) || !process.env.DB_URL || !process.env.SECRET) {
    throw new Error('An explicit operation, DB_URL and SECRET are required');
  }

  await mongoose.connect(process.env.DB_URL);
  const store = createSessionStore(process.env.DB_URL, process.env.SECRET, 7 * 24 * 60 * 60);
  try {
    if (resume) {
      if (!await processDeletion(id, store)) throw new Error('Deletion is still pending or no pending record exists');
    } else {
      const records = await AccountDeletion.find({}).select('_id').lean();
      if (!records.length) throw new Error('No deletion records were loaded');
      for (const record of records) {
        await AccountDeletion.updateOne({ _id: record._id }, { $unset: { completedAt: '', expiresAt: '' } });
        if (!await processDeletion(record._id, store)) throw new Error('Restore reconciliation is incomplete');
      }
    }
    console.log('削除処理を完了しました');
  } finally {
    await store.close();
  }
}

run().catch(() => {
  console.error('削除処理が完了しませんでした。対象DB・削除記録・画像設定を確認してください。');
  process.exitCode = 1;
}).finally(() => mongoose.disconnect());
