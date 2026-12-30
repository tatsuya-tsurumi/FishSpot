const { renderBrowserError } = require('./render-error');

const windowMs = 15 * 60 * 1000;
const maxKeys = 10000;

function reject(res, remainingMs) {
  res.set('Retry-After', String(Math.ceil(remainingMs / 1000)));
  return renderBrowserError(res, 429, '試行回数が上限に達しました。時間をおいて再度お試しください。');
}

function rollingRequests(limit, keyFor) {
  const attempts = new Map();
  let cleanupAt = 0;
  return (req, res, next) => {
    const now = Date.now();
    if (now >= cleanupAt) {
      for (const [key, times] of attempts) {
        if (times.at(-1) <= now - windowMs) attempts.delete(key);
      }
      cleanupAt = now + windowMs;
    }
    const key = keyFor(req);
    const times = (attempts.get(key) ?? []).filter(time => time > now - windowMs);
    if (times.length >= limit) return reject(res, times[0] + windowMs - now);
    if (!attempts.has(key) && attempts.size >= maxKeys) return reject(res, cleanupAt - now);
    times.push(now);
    attempts.set(key, times);
    next();
  };
}

function limitRequests(limit, keyFor = req => req.ip, { rolling = false } = {}) {
  if (rolling) return rollingRequests(limit, keyFor);
  const counts = new Map();
  let resetAt = 0;
  return (req, res, next) => {
    const now = Date.now();
    if (now >= resetAt) {
      resetAt = now + windowMs;
      counts.clear();
    }

    const key = keyFor(req);
    const count = counts.get(key) || 0;
    if (count >= limit || (!count && counts.size >= maxKeys)) return reject(res, resetAt - now);
    counts.set(key, count + 1);
    next();
  };
}

module.exports = limitRequests;
