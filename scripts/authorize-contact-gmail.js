const { execFileSync } = require('node:child_process');
const { createHash, randomBytes } = require('node:crypto');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { createServer } = require('node:http');
const path = require('node:path');

const mailbox = 'sololio.app@gmail.com';
const scope = 'https://www.googleapis.com/auth/gmail.send';

async function authorize(client, openBrowser, request = fetch) {
  const state = randomBytes(32).toString('base64url');
  const verifier = randomBytes(32).toString('base64url');
  let redirect;
  let pending = false;
  let complete;
  let fail;
  const result = new Promise((resolve, reject) => { complete = resolve; fail = reject; });
  // Avoid an unhandled rejection if the server cannot launch.
  result.catch(() => {});
  const server = createServer(async (req, res) => {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET' || !req.url?.startsWith('/oauth?')) {
      res.writeHead(400).end('認可リクエストを確認できません。');
      return;
    }
    const url = new URL(req.url, redirect);
    if (url.pathname !== '/oauth' ||
        url.searchParams.get('state') !== state || pending) {
      res.writeHead(400).end('認可リクエストを確認できません。');
      return;
    }
    pending = true;
    try {
      const code = url.searchParams.get('code');
      if (!code) throw new Error();
      const response = await request('https://oauth2.googleapis.com/token', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
        body: new URLSearchParams({
          code, client_id: client.client_id, client_secret: client.client_secret,
          code_verifier: verifier, redirect_uri: redirect, grant_type: 'authorization_code'
        })
      });
      if (!response.ok) throw new Error();
      const token = await response.json();
      if (token.scope !== scope || typeof token.refresh_token !== 'string' || !token.refresh_token) throw new Error();
      res.end('送信専用の認可を確認しました。ターミナルで保存結果を確認してください。');
      complete(token.refresh_token);
    } catch {
      res.writeHead(400).end('送信専用の認可を確認できませんでした。');
      fail(new Error('認可または更新トークンを取得できません。Google Cloudの設定と同意を確認してください。'));
    }
  });
  let timer;
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    redirect = 'http://127.0.0.1:' + server.address().port + '/oauth';
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.search = new URLSearchParams({
      client_id: client.client_id, redirect_uri: redirect, response_type: 'code',
      scope, access_type: 'offline', prompt: 'consent', login_hint: mailbox, state,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256'
    });
    timer = setTimeout(() => fail(new Error('認可の待機時間を超えました。')), 180000);
    openBrowser(url.href);
    return await result;
  } finally {
    clearTimeout(timer);
    server.close();
  }
}

async function loadClient(filename) {
  if (filename === '--from-testing-keychain') {
    const read = suffix => {
      try {
        return execFileSync('/usr/bin/security', ['find-generic-password', '-s',
          'FishSpot-Contact-Gmail-' + suffix + '-Testing', '-a', mailbox, '-w'
        ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 120000 }).trim();
      } catch {
        throw new Error('キーチェーンの退避済みクライアント情報を取得できません。');
      }
    };
    return { client_id: read('Client-Id'), client_secret: read('Client-Secret') };
  }
  const file = await fs.lstat(filename);
  if (!file.isFile() || file.uid !== process.getuid() || (file.mode & 0o077) !== 0 || file.size > 16384) {
    throw new Error('OAuth JSONは所有者専用の通常ファイル（chmod 600）にしてください。');
  }
  return JSON.parse(await fs.readFile(filename, 'utf8')).installed;
}

async function main() {
  const [filename, ...extra] = process.argv.slice(2);
  if (process.platform !== 'darwin' || !filename || extra.length) {
    throw new Error('MacのターミナルでOAuthクライアントJSONのパスか --from-testing-keychain を指定してください。');
  }
  const client = await loadClient(filename);
  if (!client || typeof client.client_id !== 'string' || !client.client_id.endsWith('.apps.googleusercontent.com') ||
      typeof client.client_secret !== 'string' || !client.client_secret) {
    throw new Error('デスクトップアプリ用のOAuthクライアントJSONを指定してください。');
  }
  const refreshToken = await authorize(client, url => {
    execFileSync('/usr/bin/open', [url], { stdio: 'ignore' });
  });
  const cache = await fs.mkdtemp(path.join(tmpdir(), 'fishspot-oauth-swift-'));
  try {
    execFileSync('/usr/bin/swift', ['-module-cache-path', cache, path.join(__dirname, 'store-contact-gmail-keychain.swift')], {
      input: JSON.stringify({ clientId: client.client_id, clientSecret: client.client_secret, refreshToken }),
      stdio: ['pipe', 'inherit', 'inherit']
    });
  } finally {
    await fs.rm(cache, { recursive: true, force: true });
  }
}

if (require.main === module) {
  main().catch(error => {
    const known = /^(Macのターミナル|OAuth JSONは|デスクトップアプリ用|認可の待機|認可または|キーチェーンの退避済み)/u;
    console.error(known.test(error.message) ? error.message : '設定を完了できませんでした。認可・JSON・キーチェーンを確認してください。');
    process.exitCode = 1;
  });
}

module.exports = authorize;
