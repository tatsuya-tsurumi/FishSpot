const assert = require('node:assert/strict');
const { test } = require('node:test');
const express = require('express');
const session = require('express-session');
const flash = require('connect-flash');
const createContactRouter = require('../routes/contact');
const { address, createContactMailer } = require('../contact-mail');
const { protectForms } = require('../csrf');

test('Gmail adapter fixes delivery identity, validates Reply-To and sends the body as plain text', async () => {
  let sent = 0;
  const request = async (url, options) => {
    if (url === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: 'fixture-token' });
    sent++;
    assert.equal(url, 'https://gmail.googleapis.com/gmail/v1/users/' + encodeURIComponent(address) + '/messages/send');
    const mime = Buffer.from(JSON.parse(options.body).raw, 'base64url').toString();
    const [headers, body] = mime.split('\r\n\r\n');
    assert.match(headers, new RegExp('From: ' + address + '\\r\\nTo: ' + address));
    assert.ok(headers.includes('Reply-To: visitor@example.com\r\n'));
    assert.ok(!headers.includes('Bcc:'));
    assert.ok(Buffer.from(body, 'base64').toString().includes('Bcc: fake@example.com'));
    return Response.json({ id: 'fixture' });
  };
  const mail = createContactMailer({
    CONTACT_GMAIL_CLIENT_ID: 'fixture-id',
    CONTACT_GMAIL_CLIENT_SECRET: 'fixture-secret',
    CONTACT_GMAIL_REFRESH_TOKEN: 'fixture-refresh'
  }, request);
  const base = { name: '例', category: 'その他', message: 'Bcc: fake@example.com', email: 'visitor@example.com' };
  assert.equal(await mail({ ...base, email: 'visitor@example.com\r\nBcc: fake@example.com' }), 'rejected');
  assert.equal(await mail({ ...base, email: 'visitor@example.com\n' }), 'rejected');
  assert.equal(await mail(base), 'accepted');
  assert.equal(sent, 1);
});

test('contact uses CSRF, retains rejected submissions, and never sends a claimed ticket twice', async t => {
  let calls = 0;
  const app = express();
  app.use(express.urlencoded({ extended: true }));
  app.use(session({ secret: 'isolated-contact-session', resave: false, saveUninitialized: false }));
  app.use((req, res, next) => {
    res.render = (view, data) => res.json(view === 'contact' ? { ...data, csrf: res.locals.formCsrfToken() } : data);
    next();
  });
  app.use(protectForms);
  app.use(flash());
  app.use('/contact', createContactRouter(async () => ['rejected', 'unknown', 'accepted'][calls++]));
  const server = await new Promise(resolve => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = 'http://127.0.0.1:' + server.address().port + '/contact';
  const form = await fetch(url);
  const cookie = form.headers.get('set-cookie').split(';')[0];
  const { csrf, ticket } = await form.json();
  const data = { _csrf: csrf, ticket, email: 'visitor@example.com', category: 'その他',
    message: '使い捨てのテスト内容', consent: 'yes', website: '' };
  const post = fields => fetch(url, {
    method: 'POST', redirect: 'manual', headers: { Cookie: cookie }, body: new URLSearchParams(fields)
  });
  assert.equal((await post({ ...data, _csrf: 'bad' })).status, 403);
  assert.equal((await post({ ...data, website: 'filled' })).status, 400);
  assert.equal((await post({ ...data, email: 'visitor@example.com\n' })).status, 400);
  assert.equal(calls, 0);
  const first = await post(data);
  assert.equal(first.status, 503);
  assert.equal((await first.json()).fields.message, data.message);
  const second = await post(data);
  assert.equal(second.status, 503);
  assert.equal((await second.json()).retry, false);
  assert.equal((await post(data)).status, 409);
  assert.equal(calls, 2);

  const otherForm = await fetch(url);
  const otherCookie = otherForm.headers.get('set-cookie').split(';')[0];
  const other = await otherForm.json();
  const send = () => fetch(url, {
    method: 'POST', redirect: 'manual', headers: { Cookie: otherCookie },
    body: new URLSearchParams({ ...data, _csrf: other.csrf, ticket: other.ticket })
  });
  assert.equal((await send()).status, 303);
  assert.notEqual((await send()).status, 303);
  assert.equal(calls, 3);
  const limitedForm = await fetch(url);
  const limitedCookie = limitedForm.headers.get('set-cookie').split(';')[0];
  const limited = await limitedForm.json();
  const blocked = await fetch(url, {
    method: 'POST', headers: { Cookie: limitedCookie },
    body: new URLSearchParams({ ...data, _csrf: limited.csrf, ticket: limited.ticket })
  });
  assert.equal(blocked.status, 429);
  assert.ok(blocked.headers.has('retry-after'));
  assert.equal(calls, 3);
});
