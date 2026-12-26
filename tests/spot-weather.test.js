const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createWeatherService } = require('../spot-weather');

const base = Date.parse('2026-12-24T14:55:00Z');
const start = Date.parse('2026-12-24T00:00:00Z');
const hour = 3600000;
const point = [139.8, 35.6];
const tokyoDay = time => new Date(time + 9 * hour).toISOString().slice(0, 10);

function hourly(time = base) {
  const midnight = Date.parse(tokyoDay(time) + 'T00:00:00Z');
  return {
    time: Array.from({ length: 48 }, (_, i) => new Date(midnight + i * hour).toISOString().slice(0, 16)),
    weather_code: Array(48).fill(0),
    temperature_2m: Array(48).fill(11),
    precipitation_probability: Array(48).fill(0),
    wind_speed_10m: Array(48).fill(2.4),
    wind_direction_10m: Array(48).fill(225)
  };
}
const reply = time => Response.json({ hourly: hourly(time) });

test('2日分の抽出、欠損値、取得の重複防止、JST日付変更', async () => {
  let time = base;
  let calls = 0;
  const get = createWeatherService({ now: () => time, request: async (url, init) => {
    calls++;
    assert.equal(new URL(url).searchParams.get('wind_speed_unit'), 'ms');
    assert.equal(new URL(url).searchParams.get('latitude'), '35.6');
    assert(init.signal instanceof AbortSignal);
    const data = hourly(time);
    data.temperature_2m[0] = null;
    data.precipitation_probability[3] = 101;
    return Response.json({ hourly: data });
  } });
  const [first, concurrent] = await Promise.all([get(point), get(point)]);
  assert.equal(calls, 1);
  assert.deepEqual(first, concurrent);
  assert.equal(first.status, 200);
  assert.equal(first.data.days.length, 2);
  for (const day of first.data.days) assert.deepEqual(day.slots.map(slot => slot.hour), [0,3,6,9,12,15,18,21]);
  assert.equal(first.data.days[0].slots[0].temperature, null);
  assert.equal(first.data.days[0].slots[0].rain, 0);
  assert.equal(first.data.days[0].slots[1].rain, null);
  assert.deepEqual(await get(point), first);
  time += 6 * 60000;
  assert.equal((await get(point)).data.days[0].date, '2026-12-25');
  assert.equal(calls, 2);
});

test('上流失敗・タイムアウト・不正レスポンスを短時間キャッシュする', async () => {
  let time = base;
  let calls = 0;
  const get = createWeatherService({ now: () => time, request: async () => {
    calls++;
    if (calls === 1) throw new DOMException('mock timeout', 'TimeoutError');
    if (calls === 2) return Response.json({ hourly: {} });
    return new Response(null, { status: 429 });
  } });
  assert.deepEqual(await get(point), { status: 503 });
  assert.deepEqual(await get(point), { status: 503 });
  assert.equal(calls, 1);
  time += 60000;
  assert.deepEqual(await get(point), { status: 503 });
  time += 60000;
  assert.deepEqual(await get(point), { status: 503 });
  assert.deepEqual(await get([140, 35.6]), { status: 429 });
  assert.equal(calls, 3);
});

test('同時4件、分あたり120件、500件のキャッシュ上限', async () => {
  let time = start;
  const releases = [];
  const get = createWeatherService({ now: () => time, request: () => new Promise(resolve => releases.push(resolve)) });
  const inProgress = Array.from({ length: 4 }, (_, i) => get([139 + i, 35.6]));
  assert.deepEqual(await get([143, 35.6]), { status: 429 });
  releases.forEach(resolve => resolve(reply(time)));
  assert((await Promise.all(inProgress)).every(result => result.status === 200));

  let calls = 0;
  const limited = createWeatherService({ now: () => time, request: () => { calls++; return reply(time); } });
  for (let i = 0; i < 502; i++) {
    if (i % 120 === 0 && i !== 0) {
      assert.deepEqual(await limited([149, 35.6]), { status: 429 });
      time += 60000;
    }
    assert.equal((await limited([139 + i / 1000, 35.6])).status, 200);
  }
  assert.equal(calls, 502);
  await limited([139 + 501/1000, 35.6]);
  assert.equal(calls, 502);
  await limited([139, 35.6]);
  assert.equal(calls, 503);
});
