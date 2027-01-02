const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');
const { createServer } = require('node:net');
const { once } = require('node:events');
const { test } = require('node:test');
const mongoose = require('mongoose');
const { uploader } = require('cloudinary').v2;
const Spot = require('../../models/spot');
const Review = require('../../models/review');
const User = require('../../models/user');
const Report = require('../../models/report');
const { preview, apply } = require('../../report-moderation');

const name = 'fishspot_moderation_test_' + randomUUID().replaceAll('-', '');
const url = 'mongodb://127.0.0.1:27017/' + name;
const environment = { ...process.env, DB_URL: url, NODE_ENV: 'test', SECRET: randomUUID(),
  CLOUDINARY_URL: '', CLOUDINARY_CLOUD_NAME: '', CLOUDINARY_KEY: '', CLOUDINARY_SECRET: '',
  CLOUDINARY_ASSET_FOLDER: '', FISHSPOT_REPORTS_DB: name };

function spot(values) {
  return Spot.create({ sourceType: 'user', title: '検証釣り場', description: '検証説明',
    geometry: { type: 'Point', coordinates: [139.65, 35.41] }, ...values });
}

function report(spotId, reviewId) {
  return Report.create({ spotId, targetId: reviewId ?? spotId, reason: reviewId ? 'spam' : 'inaccurate',
    targetType: reviewId ? 'review' : 'spot' });
}

async function cli(args, input = '') {
  const child = spawn(process.execPath, ['scripts/manage-reports.js', ...args], { env: environment });
  child.stdout.setEncoding('utf8');
  let stdout = '';
  child.stdout.on('data', data => { stdout += data; });
  child.stderr.resume();
  child.stdin.end(input);
  const [code] = await once(child, 'close');
  return { code, body: stdout ? JSON.parse(stdout) : null };
}

async function startApp(t) {
  const listener = createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const { port } = listener.address();
  await new Promise(resolve => listener.close(resolve));
  const child = spawn(process.execPath, ['app.js'], { env: { ...environment, PORT: String(port) } });
  t.after(async () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const finished = once(child, 'exit');
    child.kill();
    await finished;
  });
  child.stderr.resume();
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('検証用アプリが起動しません。')), 12000);
    child.stdout.on('data', data => {
      if (data.toString().includes('リクエスト待受中')) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.once('exit', code => { clearTimeout(timer); reject(new Error('検証用アプリの終了: ' + code)); });
  });
  return 'http://127.0.0.1:' + port;
}

async function openForm(origin, path, cookie) {
  const response = await fetch(origin + path, { redirect: 'manual', headers: cookie ? { Cookie: cookie } : {} });
  assert.equal(response.status, 200);
  return { token: (await response.text()).match(/name="_csrf" value="([a-f0-9]{64})"/u)?.[1],
    cookie: response.headers.get('set-cookie')?.split(';')[0] ?? cookie };
}

async function login(origin, password) {
  const { token, cookie } = await openForm(origin, '/login');
  assert.ok(token && cookie);
  return fetch(origin + '/login', { method: 'POST', redirect: 'manual', headers: { Cookie: cookie },
    body: new URLSearchParams({ username: 'moderation-fixture', password, _csrf: token }) });
}

test('報告措置は専用ローカルDBに限定し、承認・関連データ・認証を照合する', async t => {
  await mongoose.connect(url, { serverSelectionTimeoutMS: 5000 });
  t.after(async () => {
    try {
      if (mongoose.connection.name === name) await mongoose.connection.dropDatabase();
    } finally { await mongoose.disconnect(); }
  });

  await t.test('CLIは古い確認値を拒否し、訂正と却下を記録する', async () => {
    const target = await spot();
    const item = await report(target._id);
    const args = [String(item._id), 'delete-spot'];
    const plan = await cli(['preview', ...args]);
    assert.equal(plan.code, 0);
    assert.equal(plan.body.objectId, String(target._id));
    await Spot.updateOne({ _id: target._id }, { $set: { description: '別の変更' }, $inc: { __v: 1 } });
    assert.equal((await cli(['apply', ...args, '--approve', plan.body.approval], '検証理由')).code, 1);
    assert.ok(await Spot.exists({ _id: target._id }));
    assert.equal((await Report.findById(item._id).select('+moderation')).moderation, undefined);

    const correction = { description: '利用の可否は管理者に確認してください。', fishingStatus: 'unknown' };
    const corrected = await preview(String(item._id), 'correct-spot', correction);
    assert.equal(corrected.target.before.description, '別の変更');
    const result = await apply(String(item._id), 'correct-spot', correction, corrected.approval, '検証理由');
    assert.equal(result.outcome, 'applied');
    assert.equal((await Spot.findById(target._id)).description, correction.description);
    assert.deepEqual((await Spot.findById(target._id)).geometry.coordinates, [139.65, 35.41]);
    const shown = await cli(['show', String(item._id)]);
    assert.equal(shown.body.report.moderation[0].outcome, 'applied');
    assert.equal(shown.body.report.moderation[0].reason, '検証理由');
    assert.ok(shown.body.report.moderation[0].finishedAt);
    assert.equal(shown.body.report.moderation[0].corrected.description, correction.description);
    assert.equal((await cli(['resolve', String(item._id), '対応済み'])).code, 0);
    const unnecessary = await report(target._id);
    assert.equal((await cli(['dismiss', String(unnecessary._id), '対応不要'])).body.status, 'dismissed');
  });

  await t.test('投稿削除は共有資産を保持し、画像エラーを確認待ちとして記録する', async t => {
    const ownReview = await Review.create({ body: '対象レビュー', rating: 1 });
    const sharedReview = await Review.create({ body: '共有レビュー', rating: 2 });
    const shared = { filename: 'fishspot-dev/shared-asset' };
    const asset = { filename: 'fishspot-dev/removed-asset' };
    const target = await spot({ reviews: [ownReview._id, sharedReview._id], images: [shared, asset] });
    const sibling = await spot({ reviews: [sharedReview._id], images: [shared] });
    const item = await report(target._id);
    const calls = [];
    t.mock.method(uploader, 'destroy', async id => {
      calls.push(id);
      return { result: 'error' };
    });
    t.mock.method(console, 'error', () => {});
    const plan = await preview(String(item._id), 'delete-spot');
    assert.deepEqual(plan.target.imageIds, [asset.filename]);
    assert.deepEqual(plan.target.reviewIds, [String(ownReview._id)]);
    const result = await apply(String(item._id), 'delete-spot', undefined, plan.approval, '検証理由');
    assert.equal(result.outcome, 'check-required');
    assert.deepEqual(calls, [asset.filename]);
    assert.equal(await Spot.exists({ _id: target._id }), null);
    assert.equal(await Review.exists({ _id: ownReview._id }), null);
    assert.ok(await Spot.exists({ _id: sibling._id }));
    assert.ok(await Review.exists({ _id: sharedReview._id }));
    const audit = (await Report.findById(item._id).select('+moderation')).moderation[0];
    assert.deepEqual([...audit.imageIds], [asset.filename]);
    assert.equal(audit.outcome, 'check-required');
    assert.equal((await cli(['resolve', String(item._id), '照合前'])).code, 1);
    assert.equal((await cli(['record-check', String(item._id), result.id, 'applied', '--confirm'], '隔離環境で残存資産を照合済み')).code, 0);
    assert.equal((await cli(['resolve', String(item._id), '照合後'])).code, 0);
  });

  await t.test('レビュー削除は通報と釣り場の紐付きだけを対象にする', async () => {
    const review = await Review.create({ body: '削除するレビュー', rating: 1 });
    const retained = await Review.create({ body: '残すレビュー', rating: 3 });
    const target = await spot({ reviews: [review._id, retained._id] });
    const wrongSpot = await spot();
    const invalid = await report(wrongSpot._id, review._id);
    await assert.rejects(preview(String(invalid._id), 'delete-review'), /関連/);
    const item = await report(target._id, review._id);
    const plan = await preview(String(item._id), 'delete-review');
    const result = await apply(String(item._id), 'delete-review', undefined, plan.approval, '検証理由');
    assert.equal(result.outcome, 'applied');
    assert.equal(await Review.exists({ _id: review._id }), null);
    assert.deepEqual((await Spot.findById(target._id)).reviews.map(String), [String(retained._id)]);
  });

  await t.test('アカウント制限は現在のセッションと新規ログインを無効にする', async t => {
    const password = 'moderation-fixture-test-only';
    const user = await User.register(new User({ username: 'moderation-fixture', email: 'moderation-fixture@example.com' }), password);
    const target = await spot({ author: user._id });
    const item = await report(target._id);
    const origin = await startApp(t);
    const authenticated = await login(origin, password);
    assert.equal(authenticated.status, 302);
    const cookie = authenticated.headers.get('set-cookie').split(';')[0];
    const form = await openForm(origin, '/account/delete', cookie);
    const plan = await cli(['preview', String(item._id), 'restrict-account']);
    assert.equal(plan.code, 0);
    assert.equal(plan.body.objectId, String(user._id));
    const result = await cli(['apply', String(item._id), 'restrict-account', '--approve', plan.body.approval], '検証理由');
    assert.equal(result.code, 0);
    assert.equal(result.body.outcome, 'applied');
    const request = await fetch(origin + '/account/delete', { method: 'POST', redirect: 'manual',
      headers: { Cookie: form.cookie }, body: new URLSearchParams({ _csrf: form.token, password, consent: 'yes' }) });
    assert.equal(request.status, 302);
    assert.equal(request.headers.get('location'), '/login?next=account');
    assert.equal((await login(origin, password)).status, 401);
    const unchanged = await User.findById(user._id).lean();
    assert.ok(unchanged.restrictedAt);
    assert.equal(unchanged.authVersion, 1);
    assert.ok(await Spot.exists({ _id: target._id }));
  });
});
