const { createHash, timingSafeEqual } = require('node:crypto');

function digest(value) {
  return createHash('sha256').update(value).digest();
}

function readCredentials(header) {
  if (typeof header !== 'string' || header.length > 512) return null;
  const match = /^Basic +([A-Za-z0-9+/]+={0,2})$/i.exec(header);
  if (!match) return null;
  const bytes = Buffer.from(match[1], 'base64');
  if (bytes.toString('base64') !== match[1]) return null;
  const separator = bytes.indexOf(58); // The first colon separates the username and password.
  return separator > 0 ? [bytes.subarray(0, separator), bytes.subarray(separator + 1)] : null;
}

function createPreviewAuth(env) {
  const production = env.NODE_ENV === 'production';
  const enabled = env.PREVIEW_AUTH_ENABLED;
  if (!production || enabled === 'false') return { configured: true, middleware: null };

  const { PREVIEW_AUTH_USERNAME: username, PREVIEW_AUTH_PASSWORD: password } = env;
  const configured = enabled === 'true' &&
    typeof username === 'string' && /^[A-Za-z0-9_.@-]{1,64}$/u.test(username) &&
    typeof password === 'string' && /^[!-~]{16,128}$/u.test(password);
  const expectedUser = configured ? digest(username) : null;
  const expectedPassword = configured ? digest(password) : null;

  function middleware(req, res, next) {
    res.set('Cache-Control', 'private, no-store');
    res.vary('Authorization');
    if (configured && req.secure) {
      const credentials = readCredentials(req.get('Authorization'));
      if (credentials) {
        const userMatches = timingSafeEqual(digest(credentials[0]), expectedUser);
        const passwordMatches = timingSafeEqual(digest(credentials[1]), expectedPassword);
        if (userMatches && passwordMatches) return next();
      }
    }
    // Do not invite a browser to send credentials over plaintext HTTP.
    if (req.secure) res.set('WWW-Authenticate', 'Basic realm="FishSpot Preview"');
    return res.status(401).end();
  }

  return { configured, middleware };
}

module.exports = { createPreviewAuth };
