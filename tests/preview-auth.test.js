const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createPreviewAuth } = require('../preview-auth');
const { createHealthCheck } = require('../health-check');

const production = {
  NODE_ENV: 'production',
  PREVIEW_AUTH_ENABLED: 'true',
  PREVIEW_AUTH_USERNAME: 'test-preview',
  PREVIEW_AUTH_PASSWORD: 'separate:fixture-password'
};
const header = (user = production.PREVIEW_AUTH_USERNAME, password = production.PREVIEW_AUTH_PASSWORD) =>
  'Basic ' + Buffer.from(user + ':' + password).toString('base64');

function response() {
  const headers = {};
  return {
    headers, statusCode: null, ended: false,
    set(name, value) { headers[name] = value; return this; },
    vary(name) { headers.Vary = name; return this; },
    status(code) { this.statusCode = code; return this; },
    end() { this.ended = true; }
  };
}

function authorize(middleware, authorization, secure = true) {
  const res = response();
  let passed = false;
  middleware({ secure, get: () => authorization }, res, () => { passed = true; });
  return { res, passed };
}

test('development bypasses preview and production requires an explicit setting', () => {
  for (const env of [{ NODE_ENV: 'development' }, { ...production, NODE_ENV: 'development' },
    { ...production, PREVIEW_AUTH_ENABLED: 'false' }]) {
    assert.deepEqual(createPreviewAuth(env), { configured: true, middleware: null });
  }
  for (const enabled of [undefined, '', 'yes', 'TRUE', 'false ']) {
    const result = createPreviewAuth({ ...production, PREVIEW_AUTH_ENABLED: enabled });
    assert.equal(result.configured, false);
    assert.equal(authorize(result.middleware, header()).res.statusCode, 401);
  }
});

test('missing or malformed credentials fail closed', () => {
  for (const overrides of [
    { PREVIEW_AUTH_USERNAME: undefined }, { PREVIEW_AUTH_USERNAME: 'name:extra' },
    { PREVIEW_AUTH_PASSWORD: undefined }, { PREVIEW_AUTH_PASSWORD: 'short' },
    { PREVIEW_AUTH_PASSWORD: 'invalid password with a space' }
  ]) {
    const result = createPreviewAuth({ ...production, ...overrides });
    assert.equal(result.configured, false);
    assert.equal(authorize(result.middleware, header()).res.statusCode, 401);
  }
});

test('accepts only correct Basic credentials over HTTPS and prevents caching', () => {
  const { configured, middleware } = createPreviewAuth(production);
  assert.equal(configured, true);
  assert.equal(authorize(middleware, header()).passed, true);
  assert.equal(authorize(middleware, header()).res.headers['Cache-Control'], 'private, no-store');
  for (const invalid of [undefined, 'Bearer fixture', 'Basic ****', 'Basic YQ',
    header('wrong'), header(undefined, 'incorrect-password'), header() + '=']) {
    const { res, passed } = authorize(middleware, invalid);
    assert.equal(passed, false);
    assert.equal(res.statusCode, 401);
    assert.equal(res.ended, true);
    assert.equal(res.headers['WWW-Authenticate'], 'Basic realm="FishSpot Preview"');
  }
  const plaintext = authorize(middleware, header(), false);
  assert.equal(plaintext.res.statusCode, 401);
  assert.equal(plaintext.res.headers['WWW-Authenticate'], undefined);
});

test('health check returns only status and pings the live connection with a deadline', async () => {
  const connection = {
    readyState: 1,
    db: {
      async command(command, { signal }) {
        assert.deepEqual(command, { ping: 1 });
        assert.equal(signal.aborted, false);
        return { ok: 1 };
      }
    }
  };
  const ready = response();
  await createHealthCheck(connection, true)({}, ready);
  assert.equal(ready.statusCode, 200);
  assert.deepEqual(ready.headers, { 'Cache-Control': 'no-store' });
  assert.equal(ready.ended, true);

  for (const [db, configured] of [[{ readyState: 0 }, true], [connection, false],
    [{ readyState: 1, db: { command: async () => { throw Error('private details'); } } }, true],
    [{ readyState: 1, db: { command: async () => ({ ok: 0 }) } }, true]]) {
    const unavailable = response();
    await createHealthCheck(db, configured)({}, unavailable);
    assert.equal(unavailable.statusCode, 503);
    assert.equal(unavailable.ended, true);
  }
});

test('health check aborts a stalled database ping and returns 503', async () => {
  let abortReason;
  const connection = {
    readyState: 1,
    db: {
      command(_command, { signal }) {
        return new Promise((resolve, reject) => {
          const stalledPing = setTimeout(() => resolve({ ok: 1 }), 5000);
          signal.addEventListener('abort', () => {
            clearTimeout(stalledPing);
            abortReason = signal.reason;
            reject(signal.reason);
          }, { once: true });
        });
      }
    }
  };
  const unavailable = response();
  await createHealthCheck(connection, true)({}, unavailable);
  assert.equal(abortReason?.name, 'TimeoutError');
  assert.equal(unavailable.statusCode, 503);
  assert.equal(unavailable.ended, true);
});
