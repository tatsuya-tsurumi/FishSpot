const { randomUUID } = require('node:crypto');
const mongoose = require('mongoose');
const Spot = require('../../models/spot');
const User = require('../../models/user');

const dbName = `fishspot_e2e_${randomUUID().replaceAll('-', '')}`;
// .env や親プロセスの接続先を使わず、この実行専用のローカルDBに固定する。
Object.assign(process.env, {
  NODE_ENV: 'test',
  DB_URL: `mongodb://127.0.0.1:27017/${dbName}?serverSelectionTimeoutMS=5000`,
  PORT: '31441',
  SECRET: randomUUID(),
  CLOUDINARY_URL: '',
  CLOUDINARY_CLOUD_NAME: '',
  CLOUDINARY_KEY: '',
  CLOUDINARY_SECRET: '',
  CONTACT_GMAIL_CLIENT_ID: '',
  CONTACT_GMAIL_CLIENT_SECRET: '',
  CONTACT_GMAIL_REFRESH_TOKEN: '',
});

let stopping = false;
async function stop(exitCode) {
  if (stopping) return;
  stopping = true;
  try {
    if (mongoose.connection.readyState === 1 && mongoose.connection.name === dbName) {
      await mongoose.connection.dropDatabase();
    }
    await mongoose.disconnect();
  } catch {
    console.error('Playwright専用DBの後処理に失敗しました。');
    exitCode = 1;
  }
  process.exit(exitCode);
}

process.on('SIGTERM', () => void stop(0));
process.on('SIGINT', () => void stop(0));

async function start() {
  await mongoose.connect(process.env.DB_URL);
  const legacyOwner = await User.register(
    new User({ username: 'prefecture-legacy', email: 'prefecture-legacy@example.com' }),
    'FishSpot-e2e-test-only-2026'
  );
  const galleryImages = [
    {
      url: 'https://res.cloudinary.com/fishspot-test/image/upload/gallery-portrait.png',
      officialPhoto: {
        sha256: 'a'.repeat(64), photoOrigin: 'operator', author: '検証用撮影者', photographedAt: '2026-12',
        subjectType: 'actual', modification: 'WebP変換', licenseCheckedAt: '2026-12-01',
        creditRequired: true, attribution: '検証用撮影者'
      }
    },
    {
      url: 'https://res.cloudinary.com/fishspot-test/image/upload/gallery-landscape.png',
      officialPhoto: {
        sha256: 'b'.repeat(64), author: '提供写真の撮影者', sourcePageUrl: 'https://example.com/gallery',
        license: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
        subjectType: 'surrounding', modification: 'WebP変換', licenseCheckedAt: '2026-12-01',
        creditRequired: true, attribution: '提供写真の撮影者'
      }
    },
    { url: 'https://res.cloudinary.com/fishspot-test/image/upload/gallery-post.png' }
  ];
  // 12件を超える検索結果を用意し、ページ間の条件維持を確認する。
  await Spot.create(Array.from({ length: 13 }, (_, index) => ({
    _id: index < 4 ? String(index + 1).padStart(24, '0') : undefined,
    title: `E2E [港] ${index + 1}`,
    location: index === 12 ? '東京都内の旧データ検証地点' : '神奈川県',
    description: 'ページ切り替え用の検証データです。',
    prefecture: '神奈川県',
    spotType: 'port',
    author: index === 12 ? legacyOwner._id : undefined,
    images: index <= galleryImages.length ? galleryImages.slice(0, index) : [],
    geometry: { type: 'Point', coordinates: [139.65, 35.41] },
  })));
  await Spot.create([
    {
      title: 'E2E 東京の釣り場',
      location: '東京都',
      description: '閲覧・検索・レビュー・報告用のデータです。',
      prefecture: '東京都',
      spotType: 'port',
      fishSpecies: ['アジ'],
      sourceType: 'official',
      externalId: 'fishspot-e2e-official-tokyo',
      sourceUrl: 'https://example.com/e2e-source',
      verifiedAt: new Date('2025-01-01T00:00:00Z'),
      fishingStatus: 'unknown',
      rules: '<管理者確認> 指定区域は管理者の案内をご確認ください。',
      geometry: { type: 'Point', coordinates: [139.80, 35.62] },
    },
    {
      title: 'E2E 千葉の釣り場',
      location: '千葉県',
      description: '検索結果を比較するためのデータです。',
      prefecture: '千葉県',
      spotType: 'surf',
      fishSpecies: ['シロギス'],
      geometry: { type: 'Point', coordinates: [140.07, 35.52] },
    },
  ]);
  // 開発時と同じアプリの起動処理を使う。
  require('../../app');
}

start().catch(() => {
  console.error('Playwright専用DBの準備に失敗しました。ローカルMongoDBを確認してください。');
  void stop(1);
});
