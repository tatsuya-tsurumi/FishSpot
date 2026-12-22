const { once } = require('node:events');
const { Worker, isMainThread, parentPort } = require('node:worker_threads');
const { coordinates } = require('./validation');

if (!isMainThread) {
  const { normalize } = require('@geolonia/normalize-japanese-addresses');

  parentPort.on('message', async address => {
    try {
      const result = await normalize(address, { level: 8 });
      const point = [result.point?.lng, result.point?.lat];
      if (!result.level || coordinates.validate(point).error) {
        parentPort.postMessage({ status: 404, data: {} });
        return;
      }
      parentPort.postMessage({
        status: 200,
        data: { coordinates: point, approximate: result.level < 8 || result.point.level !== 8 }
      });
    } catch {
      parentPort.postMessage({ status: 503, data: {} });
    }
  });
} else {
  // One worker preserves Geolonia's cache, limits concurrency and can cancel an in-flight download.
  let worker;
  let busy = false;

  module.exports = async function lookupAddress(address) {
    if (busy) return { status: 503, data: {} };
    busy = true;
    let active;
    try {
      if (!worker) {
        const created = new Worker(__filename);
        created.on('error', () => {});
        created.once('exit', () => {
          if (worker === created) worker = undefined;
        });
        worker = created;
      }
      active = worker;
      active.ref();
      active.postMessage(address);
      return (await once(active, 'message', { signal: AbortSignal.timeout(6500) }))[0];
    } catch (error) {
      worker = undefined;
      if (active) await active.terminate();
      return { status: error.name === 'AbortError' ? 504 : 503, data: {} };
    } finally {
      active?.unref();
      busy = false;
    }
  };
}
