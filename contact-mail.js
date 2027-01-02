const address = 'sololio.app@gmail.com';
const replyAddress = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+$(?![\s\S])/u;

function createContactMailer(env = process.env, request = fetch) {
  const values = ['CONTACT_GMAIL_CLIENT_ID', 'CONTACT_GMAIL_CLIENT_SECRET', 'CONTACT_GMAIL_REFRESH_TOKEN']
    .map(name => env[name]?.trim());
  if (values.some(value => !value)) return null;
  const [client_id, client_secret, refresh_token] = values;

  return async ({ name, email, category, message }) => {
    if (typeof email !== 'string' || !replyAddress.test(email)) return 'rejected';
    let token;
    try {
      const response = await request('https://oauth2.googleapis.com/token', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(6000),
        body: new URLSearchParams({ client_id, client_secret, refresh_token, grant_type: 'refresh_token' })
      });
      if (!response.ok) return 'rejected';
      ({ access_token: token } = await response.json());
      if (typeof token !== 'string' || !/^[A-Za-z0-9._~+/=-]+$/u.test(token)) return 'rejected';
    } catch {
      return 'rejected';
    }

    const body = Buffer.from(['名前: ' + (name || '未入力'), '返信先: ' + email,
      '種別: ' + category, '', message].join('\r\n')).toString('base64').match(/.{1,76}/gu).join('\r\n');
    const subject = Buffer.from('FishSpot お問い合わせ').toString('base64');
    const raw = Buffer.from([
      'From: ' + address, 'To: ' + address, 'Reply-To: ' + email, 'Subject: =?UTF-8?B?' + subject + '?=',
      'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: base64', '', body
    ].join('\r\n')).toString('base64url');
    try {
      const response = await request('https://gmail.googleapis.com/gmail/v1/users/' + encodeURIComponent(address) + '/messages/send', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ raw })
      });
      if (response.ok) return 'accepted';
      return [400, 401, 403, 404, 429].includes(response.status) ? 'rejected' : 'unknown';
    } catch {
      return 'unknown';
    }
  };
}

module.exports = { address, createContactMailer, replyAddress };
