const { randomBytes, timingSafeEqual } = require('node:crypto');
const { renderBrowserError } = require('./render-error');

function reject(res) {
  return renderBrowserError(res, 403, 'フォームを開き直してから、もう一度お試しください。');
}

function verifyFormToken(req, res, next) {
  const token = req.body?._csrf;
  const expected = req.session.csrfToken;
  if (!expected || typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token) ||
      !timingSafeEqual(Buffer.from(token), Buffer.from(expected))) return reject(res);
  delete req.body._csrf;
  next();
}

function protectForms(req, res, next) {
  res.locals.formCsrfToken = () => {
    res.set('Cache-Control', 'private, no-store');
    req.session.csrfToken ??= randomBytes(32).toString('hex');
    return req.session.csrfToken;
  };

  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('Sec-Fetch-Site') === 'cross-site' || !req.session.csrfToken) return reject(res);

  if (req.is('multipart/form-data')) {
    // Only these routes defer token verification until immediately after Multer.
    const upload = (req.method === 'POST' && /^\/spots\/?$/i.test(req.path)) ||
      (req.method === 'PUT' && /^\/spots\/[^/]+\/?$/i.test(req.path));
    if (upload) return next();
  } else if (!req.get('Content-Type') || req.is('application/x-www-form-urlencoded')) {
    return verifyFormToken(req, res, next);
  }
  return renderBrowserError(res, 415, 'この送信形式には対応していません。');
}

module.exports = { protectForms, verifyFormToken };
