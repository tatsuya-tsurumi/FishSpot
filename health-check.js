function createHealthCheck(connection, configured) {
  return async (_req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      if (configured && connection.readyState === 1) {
        const result = await connection.db.command({ ping: 1 }, { signal: AbortSignal.timeout(1500) });
        if (result.ok === 1) return res.status(200).end();
      }
    } catch {
      // The public check exposes readiness through status only.
    }
    return res.status(503).end();
  };
}

module.exports = { createHealthCheck };
