const forecastUrl = 'https://api.open-meteo.com/v1/forecast';
const hour = 60 * 60 * 1000;
const fields = {
  temperature_2m: [-100, 80],
  precipitation_probability: [0, 100],
  wind_speed_10m: [0, 150],
  wind_direction_10m: [0, 360]
};
const weatherCodes = new Set([0, 1, 2, 3, 45, 48, 51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 99]);

const tokyoDate = time => new Date(time + 9 * hour).toISOString().slice(0, 10);
const validNumber = (value, [min, max]) => Number.isFinite(value) && value >= min && value <= max ? value : null;

function readForecast({ hourly } = {}, startedAt) {
  const keys = ['time', 'weather_code', ...Object.keys(fields)];
  if (!hourly || !keys.every(key => Array.isArray(hourly[key]) && hourly[key].length === 48)) throw new Error('Invalid forecast');

  const days = [0, 1].map(day => {
    const date = tokyoDate(startedAt + day * 24 * hour);
    const slots = [];
    for (let h = 0; h < 24; h++) {
      const index = day * 24 + h;
      if (hourly.time[index] !== date + 'T' + String(h).padStart(2, '0') + ':00') throw new Error('Unexpected forecast time');
      if (h % 3 !== 0) continue;
      slots.push({
        hour: h,
        code: weatherCodes.has(hourly.weather_code[index]) ? hourly.weather_code[index] : null,
        temperature: validNumber(hourly.temperature_2m[index], fields.temperature_2m),
        rain: validNumber(hourly.precipitation_probability[index], fields.precipitation_probability),
        windSpeed: validNumber(hourly.wind_speed_10m[index], fields.wind_speed_10m),
        windDirection: validNumber(hourly.wind_direction_10m[index], fields.wind_direction_10m)
      });
    }
    return { date, slots };
  });
  return days;
}

function createWeatherService({ now = Date.now, request = (...args) => fetch(...args) } = {}) {
  const cache = new Map();
  const pending = new Map();
  const budgets = [
    { limit: 120, key: time => Math.floor(time / 60000) },
    { limit: 1200, key: time => Math.floor(time / hour) },
    { limit: 4000, key: tokyoDate },
    { limit: 120000, key: time => tokyoDate(time).slice(0, 7) }
  ];
  let upstreamPausedUntil = 0;

  function reserve(time) {
    for (const budget of budgets) {
      const bucket = budget.key(time);
      if (budget.bucket !== bucket) Object.assign(budget, { bucket, used: 0 });
    }
    if (budgets.some(budget => budget.used >= budget.limit)) return false;
    for (const budget of budgets) budget.used++;
    return true;
  }

  function remember(key, date, result, ttl) {
    cache.delete(key);
    cache.set(key, { date, result, expires: now() + ttl });
    if (cache.size > 500) cache.delete(cache.keys().next().value);
  }

  async function fetchForecast(key, date, [longitude, latitude], startedAt) {
    try {
      const query = new URLSearchParams({
        latitude, longitude, hourly: 'temperature_2m,precipitation_probability,weather_code,wind_speed_10m,wind_direction_10m',
        wind_speed_unit: 'ms', timezone: 'Asia/Tokyo', forecast_days: '2'
      });
      const response = await request(forecastUrl + '?' + query, {
        signal: AbortSignal.timeout(5000), redirect: 'error'
      });
      if (!response.ok) {
        if (response.status === 429) upstreamPausedUntil = now() + 60000;
        await response.body?.cancel();
        throw new Error('Forecast request failed');
      }
      const days = readForecast(await response.json(), startedAt);
      if (date !== tokyoDate(now())) return { status: 503 };
      const result = { status: 200, data: { days, fetchedAt: new Date(now()).toISOString() } };
      remember(key, date, result, hour);
      return result;
    } catch {
      const result = { status: 503 };
      remember(key, date, result, 60000);
      return result;
    }
  }

  return function getWeather(point) {
    const time = now();
    const date = tokyoDate(time);
    const key = point.join(',');
    const entry = cache.get(key);
    if (entry?.date === date && time < entry.expires) return Promise.resolve(entry.result);
    if (pending.has(key)) return pending.get(key);
    if (pending.size >= 4 || time < upstreamPausedUntil || !reserve(time)) return Promise.resolve({ status: 429 });
    const operation = fetchForecast(key, date, point, time).finally(() => pending.delete(key));
    pending.set(key, operation);
    return operation;
  };
}

module.exports = { createWeatherService, getWeather: createWeatherService() };
