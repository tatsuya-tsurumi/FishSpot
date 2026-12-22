const windowMs = 15 * 60 * 1000;

function limitRequests(limit, keyFor = req => req.ip) {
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
    if (count >= limit || (!count && counts.size >= 10000)) {
      res.set('Retry-After', String(Math.ceil((resetAt - now) / 1000)));
      return res.status(429).send('試行回数が上限に達しました。時間をおいて再度お試しください。');
    }
    counts.set(key, count + 1);
    next();
  };
}

module.exports = limitRequests;
