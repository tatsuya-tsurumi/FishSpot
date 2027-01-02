const assert = require('node:assert/strict');
const { test } = require('node:test');
const User = require('../models/user');
const { register } = require('../controllers/users');

function requestAndResponse() {
  const req = {
    body: {
      username: 'registration_fixture',
      email: 'registration-fixture@example.com',
      password: 'fixture-password-1234',
      passwordConfirmation: 'fixture-password-1234',
      consent: 'yes',
      termsVersion: '1.1',
      privacyVersion: '1.2'
    },
    app: { locals: { clearSessionCookie(res) { res.cookieCleared = true; } } },
    session: { save(done) { done(); } },
    logIn(_user, done) { done(); },
    flash(_type, message) { this.message = message; }
  };
  const res = {
    locals: {},
    status(code) { this.statusCode = code; return this; },
    render(view, data) { Object.assign(this, { view, data }); },
    redirect(path) { this.redirectTo = path; }
  };
  return { req, res };
}

test('registration saves consent, establishes a session and redirects to the home page', async t => {
  const { req, res } = requestAndResponse();
  t.mock.method(User, 'emailOwner', async () => false);
  t.mock.method(User, 'register', async user => {
    assert.equal(user.termsVersion, '1.1');
    assert.equal(user.privacyVersion, '1.2');
    assert.ok(user.consentedAt instanceof Date);
    return user;
  });
  const login = t.mock.method(req, 'logIn', (_user, done) => done());
  const save = t.mock.method(req.session, 'save', done => done());
  await register(req, res);
  assert.equal(login.mock.callCount(), 1);
  assert.equal(save.mock.callCount(), 1);
  assert.equal(req.message, 'ユーザー登録が完了しました');
  assert.equal(res.redirectTo, '/');
});

test('a form missing the current legal versions cannot register or retain consent', async t => {
  const { req, res } = requestAndResponse();
  req.body.termsVersion = '1.0';
  delete req.body.privacyVersion;
  const lookup = t.mock.method(User, 'emailOwner', async () => assert.fail('stale consent reached the database'));
  await register(req, res);
  assert.equal(lookup.mock.callCount(), 0);
  assert.equal(res.statusCode, 400);
  assert.equal(res.data.fields.consent, false);
  assert.equal(res.data.termsVersion, '1.1');
  assert.equal(res.data.privacyVersion, '1.2');
  assert.match(res.data.consentError, /改めて同意/);
});

test('registration uses the same generic response for malformed input and identity conflicts', async t => {
  const invalid = requestAndResponse();
  invalid.req.body.username = '!';
  await register(invalid.req, invalid.res);
  const emailOwner = t.mock.method(User, 'emailOwner', async () => true);
  const saveUser = t.mock.method(User, 'register', async () => assert.fail('duplicate email reached save'));
  const emailConflict = requestAndResponse();
  await register(emailConflict.req, emailConflict.res);
  assert.equal(saveUser.mock.callCount(), 0);
  emailOwner.mock.mockImplementation(async () => false);

  for (const error of [Object.assign(new Error('fixture'), { code: 11000 }),
    Object.assign(new Error('fixture'), { name: 'UserExistsError' })]) {
    saveUser.mock.mockImplementation(async () => { throw error; });
    const conflict = requestAndResponse();
    await register(conflict.req, conflict.res);
    assert.equal(conflict.res.statusCode, 400);
    assert.deepEqual(conflict.res.data.error, invalid.res.data.error);
  }
  assert.equal(emailConflict.res.statusCode, 400);
  assert.deepEqual(emailConflict.res.data.error, invalid.res.data.error);
  assert.equal(invalid.res.statusCode, 400);
});

test('registration separates a database failure from session failures and logs only fixed codes', async t => {
  const log = t.mock.method(console, 'error', () => {});
  const error = new Error('fixture private database details');
  const saveUser = t.mock.method(User, 'register', async () => { throw error; });
  t.mock.method(User, 'emailOwner', async () => false);
  const failed = requestAndResponse();
  await register(failed.req, failed.res);
  assert.equal(failed.res.statusCode, 503);
  assert.equal(failed.res.view, 'users/register');
  assert.match(failed.res.data.error[0], /登録の完了を確認できませんでした/);
  saveUser.mock.mockImplementation(async user => user);
  for (const step of ['logIn', 'save']) {
    const completed = requestAndResponse();
    const owner = step === 'logIn' ? completed.req : completed.req.session;
    owner[step] = (...args) => args.at(-1)(error);
    await register(completed.req, completed.res);
    assert.equal(completed.res.statusCode, 503);
    assert.equal(completed.res.view, 'users/registration-complete');
    assert.equal(completed.res.cookieCleared, true);
    assert.equal(completed.req.session, null);
  }
  assert.equal(saveUser.mock.callCount(), 3);
  const entries = log.mock.calls.map(call => JSON.parse(call.arguments[0]));
  assert.deepEqual(entries.map(entry => entry.code), ['account_save_failed', 'session_setup_failed', 'session_setup_failed']);
  for (const entry of entries) {
    assert.deepEqual(Object.keys(entry), ['event', 'requestId', 'code']);
    assert.match(entry.requestId, /^[a-f0-9-]{36}$/);
  }
});
