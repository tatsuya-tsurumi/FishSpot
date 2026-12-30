const assert = require('node:assert/strict');
const { test } = require('node:test');
const renderError = require('../render-error');
const { renderBrowserError } = renderError;

function response({ method = 'GET', apiEndpoint = false, error } = {}) {
  return {
    req: { method }, locals: { apiEndpoint }, headers: { 'Retry-After': '2' },
    status(status) { this.statusCode = status; return this; },
    set(name, value) { this.headers[name] = value; return this; },
    type(value) { this.contentType = value; return this; },
    send(body) { this.body = body; },
    render(view, data, callback) {
      this.view = view;
      this.data = data;
      callback(error, '<html>fixture</html>');
    }
  };
}

test('browser errors keep the status, message and existing headers', () => {
  const res = response();
  renderBrowserError(res, 429, '時間をおいてください。');
  assert.equal(res.statusCode, 429);
  assert.equal(res.headers['Retry-After'], '2');
  assert.equal(res.headers['Cache-Control'], 'private, no-store');
  assert.equal(res.view, 'error');
  assert.equal(res.data.message, '時間をおいてください。');
  assert.equal(res.data.uncertainWrite, false);
});

test('shared middleware preserves the existing response body for APIs', () => {
  const res = response({ apiEndpoint: true });
  renderBrowserError(res, 403, '入力をご確認ください。');
  assert.equal(res.statusCode, 403);
  assert.equal(res.body, '入力をご確認ください。');
  assert.equal(res.view, undefined);
});

test('a failed error template sends safe plain text with the original status', t => {
  const log = t.mock.method(console, 'error', () => {});
  const res = response({ method: 'PUT', error: Error('private fixture stack') });
  renderError(res, 500, '処理を完了できませんでした。');
  assert.equal(res.statusCode, 500);
  assert.equal(res.contentType, 'text/plain');
  assert.equal(res.data.uncertainWrite, true);
  assert.match(res.body, /^エラー 500\n/);
  assert.doesNotMatch(res.body, /private fixture/);
  assert.deepEqual(log.mock.calls[0].arguments, ['エラー画面の表示に失敗しました']);
});
