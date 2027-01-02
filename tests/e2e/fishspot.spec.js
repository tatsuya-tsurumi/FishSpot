const { test, expect } = require('@playwright/test');
const sharp = require('sharp');

const tokyoSpot = 'E2E 東京の釣り場';
const chibaSpot = 'E2E 千葉の釣り場';
const password = 'FishSpot-e2e-test-only-2026';
// MapLibre loads sprite JSON and PNG together. Use a transparent 1px sprite for the empty map.
const emptyMapSprite = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADUlEQVQImWNgYGBgAAAABQABh6FO1AAAAABJRU5ErkJggg==', 'base64');

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.fishspotCspErrors = [];
    document.addEventListener('securitypolicyviolation', event => {
      window.fishspotCspErrors.push(event.effectiveDirective + ': ' + event.blockedURI);
    });
  });
  // MapLibre本体と操作は実物を使い、外部のタイル配信と天気を置き換える。
  await page.route('**/spots/*/weather', route => route.fulfill({ status: 503, json: {} }));
  await page.route('https://cyberjapandata.gsi.go.jp/xyz/{experimental_bvmap,noto-jp}/**', route =>
    route.fulfill({ contentType: 'application/x-protobuf', body: Buffer.alloc(0) })
  );
  await page.route('https://cyberjapandata.gsi.go.jp/vector/sprite/*.json', route => route.fulfill({ json: {} }));
  await page.route('https://cyberjapandata.gsi.go.jp/vector/sprite/*.png', route =>
    route.fulfill({ contentType: 'image/png', body: emptyMapSprite })
  );
  await page.route('https://tiles.openfreemap.org/planet', route => route.fulfill({
    json: {
      tiles: ['https://tiles.openfreemap.org/planet/e2e/{z}/{x}/{y}.pbf'],
      minzoom: 0,
      maxzoom: 14,
      attribution: '<a href="https://openfreemap.org">OpenFreeMap</a>'
    }
  }));
  await page.route('https://tiles.openfreemap.org/planet/e2e/**', route =>
    route.fulfill({ contentType: 'application/x-protobuf', body: Buffer.alloc(0) })
  );
  await page.route('https://res.cloudinary.com/fishspot-test/image/upload/gallery-*.png', async route => {
    const portrait = route.request().url().endsWith('gallery-portrait.png');
    const body = await sharp({ create: {
      width: portrait ? 40 : 80, height: portrait ? 80 : 40, channels: 3, background: '#587166'
    } }).png().toBuffer();
    await route.fulfill({ contentType: 'image/png', body });
  });
});

const spotCard = (page, title) => page.getByRole('link', { name: new RegExp(title) });

async function expectMapAttribution(map) {
  const attribution = map.locator('.maplibregl-ctrl-attrib');
  for (const [name, url] of [
    ['国土地理院', 'https://maps.gsi.go.jp/development/ichiran.html'],
    ['© OpenMapTiles', 'https://openmaptiles.org/'],
    ['© OpenStreetMap contributors', 'https://www.openstreetmap.org/copyright']
  ]) {
    const link = attribution.getByRole('link', { name, exact: true });
    await expect(link).toBeVisible({ timeout: 20000 });
    await expect(link).toHaveAttribute('href', url);
  }
  await expect(attribution).toContainText('国土地理院（加工：FishSpot）');
  await expect(attribution.getByRole('link')).toHaveCount(3);
  const mapBox = await map.boundingBox();
  const creditBox = await attribution.boundingBox();
  expect(creditBox.x).toBeGreaterThanOrEqual(mapBox.x - 1);
  expect(creditBox.x + creditBox.width).toBeLessThanOrEqual(mapBox.x + mapBox.width + 1);
  expect(await attribution.evaluate(node => node.scrollWidth)).toBeLessThanOrEqual(creditBox.width + 1);
}

async function openSpot(page) {
  await page.goto('/spots/list');
  await spotCard(page, tokyoSpot).click();
  await expect(page.getByRole('heading', { name: tokyoSpot, exact: true })).toBeVisible();
}

async function fillRegistration(page, username) {
  await page.locator('#username').fill(username);
  await page.locator('#email').fill(`${username}@example.com`);
  await page.locator('#password').fill(password);
  await page.locator('#passwordConfirmation').fill(password);
  await page.locator('#registration-consent').check();
}

async function register(page, username) {
  await page.goto('/register');
  await fillRegistration(page, username);
  await page.getByRole('button', { name: '無料登録', exact: true }).click();
  await expect(page.getByRole('button', { name: /^アカウント / })).toBeVisible();
}

async function submitLogin(page, username) {
  await page.locator('#username').fill(username);
  await page.locator('#password').fill(password);
  const submit = page.getByRole('button', { name: 'ログイン', exact: true });
  await expect(submit).toHaveAttribute('data-busy-label', 'ログイン中…');
  await submit.click();
}

async function logout(page) {
  await page.getByRole('button', { name: /^アカウント / }).click();
  const submit = page.getByRole('button', { name: 'ログアウト', exact: true });
  await expect(submit).toHaveAttribute('data-busy-label', 'ログアウト中…');
  await submit.click();
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('status').filter({ hasText: 'ログアウトしました' })).toBeVisible();
  await expect(page.locator('.header-account').getByRole('link', { name: 'ログイン' })).toBeVisible();
}

test('トップ・一覧・地図・詳細を閲覧できる', async ({ page }) => {
  const home = await page.goto('/');
  expect(home.headers()['content-security-policy']).toContain("worker-src 'none'");
  expect(home.headers()['content-security-policy']).not.toContain('tiles.openfreemap.org');
  const worker = await page.request.get('/vendor/maplibre/maplibre-gl-csp-worker.js');
  expect(worker.status()).toBe(200);
  const workerCsp = worker.headers()['content-security-policy'];
  expect(workerCsp).toContain("worker-src 'self'");
  expect(workerCsp).toContain('/xyz/experimental_bvmap/');
  expect(workerCsp).toContain('https://tiles.openfreemap.org/planet/');
  expect(workerCsp).not.toMatch(/leaflet|markercluster|\/xyz\/std\/|unsafe-inline|unsafe-eval/i);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('FishSpot。');
  await expect(page.locator('[data-spot-map], [data-vector-spot-map]')).toHaveCount(0);
  await page.getByRole('link', { name: '一覧を見る' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('釣り場を探す');
  await expect(spotCard(page, tokyoSpot)).toBeVisible();
  await page.getByRole('link', { name: '地図で見る' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('地図で釣り場を探す');
  const map = page.getByRole('region', { name: '釣り場の地図', exact: true });
  await expectMapAttribution(map);
  await expect(map.locator('.maplibregl-canvas')).toBeVisible();
  expect(await page.evaluate(() => window.fishspotCspErrors)).toEqual([]);
  await page.setViewportSize({ width: 390, height: 844 });
  await expectMapAttribution(map);
  await spotCard(page, tokyoSpot).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(tokyoSpot);
  const detailMap = page.getByRole('region', { name: '釣り場の位置' });
  await expect(detailMap.locator('.maplibregl-marker')).toBeVisible({ timeout: 20000 });
  await expectMapAttribution(detailMap);
  expect(await page.evaluate(() => window.fishspotCspErrors)).toEqual([]);
});

test('地図のピンから個別の注意事項を表示できる', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const map = page.getByRole('region', { name: '釣り場の地図', exact: true });
  async function openPin(prefecture) {
    await page.goto('/spots/map?prefecture=' + encodeURIComponent(prefecture));
    await expectMapAttribution(map);
    const canvas = map.locator('.maplibregl-canvas');
    const { width, height } = await canvas.boundingBox();
    await canvas.click({ position: { x: width / 2, y: height / 2 - 12 } });
    return map.locator('.maplibregl-popup');
  }

  const popup = await openPin('東京都');
  await expect(popup).toContainText('釣り・立入りの可否は未確認です。');
  await expect(popup).not.toContainText('指定区域は管理者の案内');
  await popup.getByRole('link', { name: '注意事項を確認する' }).click();
  await expect(page).toHaveURL(/#spot-notice$/u);
  const notice = page.getByRole('region', { name: '注意事項', exact: true });
  await expect(notice).toContainText('<管理者確認> 指定区域は管理者の案内をご確認ください。');
  await expect(notice).toContainText('現地の案内・規制を優先してください。');
  await expect(notice).toContainText('地図のピンは代表地点です。');

  const unregisteredPopup = await openPin('千葉県');
  await expect(unregisteredPopup).toContainText(chibaSpot);
  await expect(unregisteredPopup.getByRole('link', { name: '注意事項を確認する' })).toHaveCount(0);
  await unregisteredPopup.getByRole('link', { name: chibaSpot }).click();
  await expect(page.getByRole('heading', { name: chibaSpot, exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: '注意事項', exact: true })).toHaveCount(0);

  await page.goto('/spots/list');
  await expect(spotCard(page, tokyoSpot)).toBeVisible();
  await expect(page.getByText('指定区域は管理者の案内', { exact: false })).toHaveCount(0);
});

test('ブラウザー用エラー画面が実際のステータスと戻り先を表示する', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [url, status, title] of [
    ['/spots/list?prefecture=invalid', 400, '検索条件を確認してください。'],
    ['/spots/address-lookup', 400, 'スポットIDが無効です。'],
    ['/fishspot-test-missing-page', 404, 'ページが見つかりませんでした。']
  ]) {
    const response = await page.goto(url);
    expect(response.status()).toBe(status);
    await expect(page.getByText(`HTTP ${status}`)).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toContainText(title);
    await expect(page.getByRole('link', { name: 'ホームへ戻る' })).toHaveAttribute('href', '/');
    await expect(page.getByRole('link', { name: '釣り場一覧を見る' })).toHaveAttribute('href', '/spots/list');
  }

  const address = await page.request.post('/spots/address-lookup', { form: { address: '検証用' } });
  expect(address.status()).toBe(403);
  expect(await address.text()).toBe('フォームを開き直してから、もう一度お試しください。');

  const weather = await page.request.get('/spots/invalid/weather');
  expect(weather.status()).toBe(400);
  expect(await weather.text()).toBe('スポットIDが無効です。');
});

test('補助の海面タイルを取得できない場合も詳細地図にピンを表示する', async ({ page }) => {
  const tileJson = 'https://tiles.openfreemap.org/planet';
  const pending = Promise.withResolvers();
  await page.route(tileJson, async route => {
    await pending.promise;
    await route.fulfill({ status: 503 });
  });
  const requested = page.waitForRequest(tileJson);
  const marker = page.getByRole('region', { name: '釣り場の位置' }).locator('.maplibregl-marker');
  try {
    await openSpot(page);
    await requested;
    await expect(marker).toBeVisible({ timeout: 20000 });
    const response = page.waitForResponse(tileJson);
    pending.resolve();
    expect((await response).status()).toBe(503);
  } finally {
    pending.resolve();
  }
  await expect(marker).toBeVisible();
  await expect(page.locator('[data-map-status]')).toBeHidden();
  expect(await page.evaluate(() => window.fishspotCspErrors)).toEqual([]);
});

test('詳細写真は枚数に応じて表示し、番号を矢印・キー・スワイプで更新する', async ({ page }) => {
  await page.route('**/vendor/maplibre/maplibre-gl-csp.js', route => route.abort());
  const gallery = page.getByRole('region', { name: '釣り場の写真' });
  const count = gallery.getByRole('status');
  const previous = gallery.getByRole('button', { name: '前の写真' });
  const next = gallery.getByRole('button', { name: '次の写真' });
  const active = gallery.locator('.carousel-item.active');

  async function openGallery(spotNumber) {
    const id = String(spotNumber).padStart(24, '0');
    expect((await page.goto('/spots/' + id)).status()).toBe(200);
    await expect(page.getByRole('heading', { name: `E2E [港] ${spotNumber}`, exact: true })).toBeVisible();
    await expect(gallery).toBeVisible();
  }

  async function expectPhotoFrame(maxHeight = 440) {
    const image = active.locator('img');
    const frame = active.locator('.gallery-photo');
    await expect(image).toHaveCSS('object-fit', 'cover');
    await expect(image).toHaveCSS('object-position', '50% 68%');
    await expect(frame).toHaveCSS('mask-image', /wave\.svg|wave-edge\.svg/);
    const imageBox = await image.boundingBox();
    const frameBox = await frame.boundingBox();
    expect(imageBox).toEqual(frameBox);
    expect(frameBox.height).toBeLessThanOrEqual(maxHeight);
    const caption = await page.locator('.spot-detail-caption h1').boundingBox();
    expect(caption.y).toBeGreaterThan(frameBox.y);
    expect(caption.y + caption.height).toBeLessThan(frameBox.y + frameBox.height);
    return imageBox.height;
  }

  await openGallery(1);
  await expect(active.getByRole('img', { name: 'イメージ画像' })).toBeVisible();
  await expectPhotoFrame();
  await expect(count).toHaveCount(0);
  await expect(previous).toHaveCount(0);
  await expect(next).toHaveCount(0);

  await openGallery(2);
  await expect(active.getByRole('img', { name: '現地写真' })).toBeVisible();
  await expect(active.locator('figcaption')).toContainText('検証用撮影者撮影');
  await expect(count).toHaveCount(0);
  await expect(previous).toHaveCount(0);
  await expect(next).toHaveCount(0);

  await openGallery(3);
  await expect(count).toContainText('1 / 2');
  await next.click();
  await expect(count).toContainText('2 / 2');
  await expect(active.getByRole('link', { name: 'CC BY 4.0' })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by/4.0/');
  await previous.click();
  await expect(count).toContainText('1 / 2');

  await openGallery(4);
  await expect(count).toContainText('1 / 3');
  await expect.poll(() => active.locator('img').evaluate(img => img.naturalHeight > img.naturalWidth)).toBe(true);
  const photoHeight = await expectPhotoFrame();
  await gallery.press('ArrowRight');
  await expect(count).toContainText('2 / 3');
  await expect.poll(() => active.locator('img').evaluate(img => img.naturalWidth > img.naturalHeight)).toBe(true);
  expect(await expectPhotoFrame()).toBe(photoHeight);
  await page.getByRole('link', { name: '本文へ移動' }).press('ArrowRight');
  await expect(count).toContainText('2 / 3');
  await gallery.press('ArrowRight');
  await expect(count).toContainText('3 / 3');
  await expect(active.getByRole('img', { name: '投稿写真' })).toBeVisible();
  expect(await expectPhotoFrame()).toBe(photoHeight);
  await page.clock.install();
  await page.clock.runFor(5500);
  await expect(count).toContainText('3 / 3');

  const detailUrl = page.url();
  const touch = await page.context().newCDPSession(page);
  await touch.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(detailUrl);
  await expect(count).toContainText('1 / 3');
  const mobilePhotoHeight = await expectPhotoFrame(320);
  const photo = await active.locator('.gallery-photo').boundingBox();
  const y = Math.round(photo.y + photo.height / 2);
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchStart', touchPoints: [{ x: Math.round(photo.x + photo.width * .7), y }]
  });
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchMove', touchPoints: [{ x: Math.round(photo.x + photo.width * .3), y }]
  });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(count).toContainText('2 / 3');
  expect(await expectPhotoFrame(320)).toBe(mobilePhotoHeight);
  await next.click();
  await expect(count).toContainText('3 / 3');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  expect(await page.evaluate(() => window.fishspotCspErrors)).toEqual([]);
});

test('詳細で今日・明日の天気を表示し、取得失敗時も閲覧できる', async ({ page }) => {
  let requests = 0;
  const slots = Array.from({ length: 8 }, (_, index) => ({
    hour: index * 3, code: 0, temperature: index ? 11 : null, rain: 0, windSpeed: 2.4, windDirection: 225
  }));
  await page.route('**/spots/*/weather', route => {
    requests++;
    return requests === 1 ? route.fulfill({ json: {
      fetchedAt: '2026-12-24T23:10:00Z',
      days: [{ date: '2026-12-25', slots }, { date: '2026-12-26', slots }]
    } }) : route.fulfill({ status: 503, json: {} });
  });
  await openSpot(page);
  const weather = page.getByRole('region', { name: '釣り場の天気予報' });
  for (const day of ['今日', '明日']) {
    await weather.getByRole('tab', { name: day }).click();
    const panel = weather.getByRole('tabpanel', { name: day });
    await expect(panel.locator('thead th')).toHaveText(['時間', '00:00', '03:00', '06:00', '09:00', '12:00', '15:00', '18:00', '21:00']);
    await expect(panel.getByText('―', { exact: true })).toBeVisible();
    await expect(panel.getByRole('img', { name: '晴れ' })).toHaveCount(8);
  }
  expect(requests).toBe(1);
  await expect(weather.getByRole('link', { name: 'Open-Meteo' })).toBeVisible();
  await expect(weather.locator('time')).toHaveAttribute('datetime', '2026-12-24T23:10:00Z');
  await expect(weather.getByText(/予報は目安です/)).toBeVisible();
  expect((await page.reload()).status()).toBe(200);
  await expect(weather.getByText(/天気予報を取得できません/)).toBeVisible();
  await expect(page.getByRole('heading', { name: tokyoSpot })).toBeVisible();
});

test('都道府県・釣り場名で検索し、ページ切り替えと地図に条件を引き継げる', async ({ page }) => {
  await page.goto('/');
  const prefecture = page.getByLabel('都道府県');
  const title = page.getByLabel('釣り場名');
  const search = page.getByRole('button', { name: '検索', exact: true });

  await title.fill(' e2e 千葉 ');
  await page.getByRole('button', { name: '釣り場を探す', exact: true }).click();
  await expect(title).toHaveValue('e2e 千葉');
  await expect(spotCard(page, chibaSpot)).toBeVisible();
  await expect(spotCard(page, tokyoSpot)).toHaveCount(0);

  await page.getByRole('link', { name: '条件をクリア' }).click();
  await expect(page.getByText(/検索結果\s*15\s*件/)).toBeVisible();
  await expect(spotCard(page, chibaSpot)).toBeVisible();
  await expect(spotCard(page, tokyoSpot)).toBeVisible();

  await prefecture.selectOption('東京都');
  await search.click();
  await expect(spotCard(page, tokyoSpot)).toBeVisible();
  await expect(spotCard(page, chibaSpot)).toHaveCount(0);

  await title.fill('千葉');
  await search.click();
  await expect(page.getByText(/検索結果\s*0\s*件/)).toBeVisible();

  await prefecture.selectOption('千葉県');
  await search.click();
  await expect(page.getByText(/検索結果\s*1\s*件/)).toBeVisible();
  await expect(spotCard(page, chibaSpot)).toBeVisible();

  await prefecture.selectOption('');
  await title.fill('.*');
  await search.click();
  await expect(page.getByText(/検索結果\s*0\s*件/)).toBeVisible();

  await prefecture.selectOption('神奈川県');
  await title.fill('[港]');
  await search.click();
  const cardLinks = () => page.locator('.browse-cards .spot-card-link').evaluateAll(links =>
    links.map(link => link.getAttribute('href')));
  await expect(page.getByText('13件中 1〜12件を表示')).toBeVisible();
  const firstPage = await cardLinks();
  await page.getByRole('link', { name: '次へ', exact: true }).click();
  await expect(page.getByText('13件中 13〜13件を表示')).toBeVisible();
  expect(Object.fromEntries(new URL(page.url()).searchParams)).toEqual({
    prefecture: '神奈川県', title: '[港]', page: '2'
  });
  const listLinks = [...firstPage, ...await cardLinks()].sort();
  await page.getByRole('link', { name: '地図で見る' }).click();
  await expect(prefecture).toHaveValue('神奈川県');
  await expect(title).toHaveValue('[港]');
  expect(new URL(page.url()).searchParams.has('page')).toBe(false);
  expect((await cardLinks()).sort()).toEqual(listLinks);
  const mapData = JSON.parse(await page.locator('[data-vector-spot-map]').getAttribute('data-map-data'));
  expect(mapData.features.map(feature => '/spots/' + feature.properties.id).sort()).toEqual(listLinks);

  for (const query of ['title[$ne]=x', 'title=a&title=b', 'title=%00', 'title=' + 'a'.repeat(101)]) {
    expect((await page.request.get('/spots/list?' + query)).status()).toBe(400);
  }
});

test('登録・ログアウト・ログインとログイン後の遷移', async ({ page }) => {
  const username = 'phase4-login';
  await page.goto('/');
  await expect(page.locator('.desktop-nav .active, .desktop-nav [aria-current]')).toHaveCount(0);
  await expect(page.locator('.header-account').getByRole('link', { name: 'ログイン' })).toBeVisible();
  await register(page, username);
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('status').filter({ hasText: 'ユーザー登録が完了しました' })).toBeVisible();
  await expect(page.locator('.desktop-nav .active, .desktop-nav [aria-current]')).toHaveCount(0);

  await logout(page);

  await page.goto('/login');
  await submitLogin(page, username);
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('button', { name: /^アカウント / })).toBeVisible();
  await logout(page);

  // 認証が必要な画面を開いた場合は、その画面へ戻る。
  await page.goto('/spots/new');
  await expect(page).toHaveURL('/login');
  await submitLogin(page, username);
  await expect(page).toHaveURL('/spots/new');

  await page.goto('/account');
  await logout(page);
  await page.goto('/account/details');
  await expect(page).toHaveURL('/login');
});

test('登録中は連続クリックとEnterを抑止し、入力エラーや戻る操作後に再送できる', async ({ page }) => {
  let posts = 0;
  let releasePost;
  let registerHtml;
  await page.route('**/register', async route => {
    if (route.request().method() !== 'POST') return route.continue();
    posts++;
    await new Promise(resolve => { releasePost = resolve; });
    await route.fulfill({ status: 503, contentType: 'text/html; charset=utf-8', body: registerHtml });
  });
  for (const trigger of ['click', 'enter']) {
    const before = posts;
    const response = await page.goto('/register');
    registerHtml = await response.text();
    const submit = page.locator('form[action="/register"] button[type="submit"]');
    // 遷移が始まる前の状態を記録し、503画面で読み戻す。
    await submit.evaluate(button => {
      sessionStorage.removeItem('registration-submit-state');
      document.addEventListener('submit', event => {
        if (!event.defaultPrevented) {
          sessionStorage.setItem('registration-submit-state', JSON.stringify([button.disabled, button.textContent]));
        }
      });
    });
    await submit.click(); // ネイティブの入力検証で送信されない。
    await expect(submit).toBeEnabled();
    expect(posts).toBe(before);
    await fillRegistration(page, 'registration-fixture');
    if (trigger === 'click') {
      const button = await submit.boundingBox();
      await page.mouse.dblclick(button.x + button.width / 2, button.y + button.height / 2);
    } else {
      await page.locator('#passwordConfirmation').focus();
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
    }
    await expect.poll(() => posts).toBe(before + 1);
    const failed = page.waitForResponse(response => response.request().method() === 'POST' && response.status() === 503);
    releasePost();
    await failed;
    await expect(submit).toBeEnabled();
    await expect(submit).toHaveText('無料登録');
    expect(await page.evaluate(() => sessionStorage.getItem('registration-submit-state'))).toBe('[true,"登録中…"]');
    await page.goBack();
    await expect(submit).toBeEnabled();
    await expect(submit).toHaveText('無料登録');
    expect(posts).toBe(before + 1);
  }
});

test('登録とログインのパスワードは欄ごとに切り替えられ、フォームを送信しない', async ({ page }) => {
  const posts = [];
  await page.route(/\/(?:register|login)$/, route => {
    if (route.request().method() !== 'POST') return route.continue();
    posts.push(route.request().method());
    return route.abort();
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/register');
  await fillRegistration(page, 'password-toggle-fixture');
  const input = page.locator('#password');
  const confirmation = page.locator('#passwordConfirmation');
  const show = page.getByRole('button', { name: 'パスワード（15〜128文字）の表示切替' });
  const showConfirmation = page.getByRole('button', { name: 'パスワード確認の表示切替' });
  await expect(input).toHaveAttribute('type', 'password');
  await expect(confirmation).toHaveAttribute('type', 'password');
  await expect(input).toHaveAttribute('autocomplete', 'new-password');
  await expect(input).toHaveAttribute('minlength', '15');
  await expect(confirmation).toHaveAttribute('required', '');
  await expect(show.locator('.password-toggle-show')).toBeVisible();
  await expect(show.locator('.password-toggle-hide')).toBeHidden();
  await input.focus();
  await page.keyboard.press('Tab');
  await expect(show).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(input).toHaveAttribute('type', 'text');
  await expect(confirmation).toHaveAttribute('type', 'password');
  await expect(show).toHaveAttribute('aria-pressed', 'true');
  await expect(show.locator('.password-toggle-hide')).toBeVisible();
  await expect(show.locator('.password-toggle-show')).toBeHidden();
  await showConfirmation.click();
  await show.press('Space');
  await expect(input).toHaveAttribute('type', 'password');
  await expect(confirmation).toHaveAttribute('type', 'text');
  await showConfirmation.click();
  await expect(confirmation).toHaveAttribute('type', 'password');
  await expect(input).toHaveValue(password);
  await expect(confirmation).toHaveValue(password);
  await expect(page.locator('form[action="/register"] button[type="submit"]')).toBeEnabled();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/login');
  await page.locator('#username').fill('password-toggle-fixture');
  await input.fill(password);
  const loginToggle = page.getByRole('button', { name: 'パスワードの表示切替' });
  await expect(input).toHaveAttribute('type', 'password');
  await expect(input).toHaveAttribute('autocomplete', 'current-password');
  await loginToggle.click();
  await expect(input).toHaveAttribute('type', 'text');
  await loginToggle.click();
  await expect(input).toHaveAttribute('type', 'password');
  await expect(input).toHaveValue(password);
  await expect(page.locator('form[action="/login"] button[type="submit"]')).toBeEnabled();
  expect(posts).toHaveLength(0);
});

test('一覧と地図のヘッダーでは対応する項目だけを選択する', async ({ page }) => {
  for (const [path, desktop, mobile] of [
    ['/', null, null],
    ['/spots/list', '釣り場を探す', '釣り場を探す'],
    ['/spots', '地図', '地図で探す']
  ]) {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(path);
    const desktopSelected = page.locator('.desktop-nav .active[aria-current="page"]');
    if (desktop) await expect(desktopSelected).toHaveText(desktop);
    else await expect(page.locator('.desktop-nav .active, .desktop-nav [aria-current]')).toHaveCount(0);
    await page.setViewportSize({ width: 390, height: 844 });
    const menu = page.getByRole('navigation', { name: 'モバイルナビゲーション' });
    await menu.getByRole('button', { name: 'メニュー' }).click();
    await expect(menu.getByRole('link', { name: 'ログイン' })).toBeVisible();
    const selected = menu.locator('[aria-current="page"]');
    if (mobile) await expect(selected).toHaveText(mobile);
    else await expect(selected).toHaveCount(0);
  }
});

test('通信切断・タイムアウト後は自動再送せず登録画面を開き直せる', async ({ page }) => {
  let posts = 0;
  for (const [width, failure] of [[1280, 'connectionreset'], [390, 'timedout']]) {
    await page.setViewportSize({ width, height: 844 });
    await page.route('**/register', async route => {
      if (route.request().method() !== 'POST') return route.continue();
      posts++;
      await route.abort(failure);
    });
    await page.goto('/register');
    await fillRegistration(page, 'registration-network-fixture');
    const failed = page.waitForEvent('requestfailed', request => request.method() === 'POST' &&
      new URL(request.url()).pathname === '/register');
    const errorPage = page.waitForEvent('framenavigated', frame => frame === page.mainFrame());
    const before = posts;
    await page.getByRole('button', { name: '無料登録', exact: true }).click({ noWaitAfter: true });
    const request = await failed;
    expect(request.failure().errorText).toMatch(failure === 'timedout' ? /ERR_TIMED_OUT/ : /ERR_CONNECTION_RESET/);
    await errorPage;
    await page.goto('/register');
    await expect(page.getByRole('button', { name: '無料登録', exact: true })).toBeEnabled();
    expect(posts).toBe(before + 1);
    await page.unroute('**/register');
  }
});

async function getFormToken(page, path) {
  const form = await page.request.get(path);
  expect(form.ok()).toBeTruthy();
  const token = /name="_csrf" value="([a-f0-9]{64})"/.exec(await form.text())?.[1];
  expect(token).toBeTruthy();
  return token;
}

async function openNewSpotForm(page, username, title) {
  // 登録後のリダイレクトを追わず、投稿フォームの操作に絞る。
  const token = await getFormToken(page, '/register');
  const registration = await page.request.post('/register', {
    maxRedirects: 0,
    form: {
      username, email: `${username}@example.com`, password, passwordConfirmation: password,
      consent: 'yes', termsVersion: '1.1', privacyVersion: '1.2', _csrf: token
    },
  });
  expect(registration.status()).toBe(302);
  await fillNewSpotForm(page, title);
}

async function fillNewSpotForm(page, title) {
  await page.goto('/spots/new');
  await page.locator('#spot-title').fill(title);
  await page.getByLabel('都道府県').selectOption('東京都');
  await page.locator('#spot-location').fill('東京都内の検証用地点');
  await page.getByLabel('釣り場の種類').selectOption('port');
  await page.locator('#spot-description').fill('Playwrightで登録する検証専用の釣り場です。');
}

test('地図・住所検索で位置を指定し、入力エラー後も座標を保持する', async ({ page }) => {
  await openNewSpotForm(page, 'phase4-position', 'E2E 位置指定');
  const picker = page.getByRole('region', { name: '釣り場の位置指定' });
  const lookup = page.getByRole('button', { name: '住所を検索' });
  const longitude = page.locator('[data-spot-longitude]');
  const latitude = page.locator('[data-spot-latitude]');
  await expect(lookup).toBeEnabled({ timeout: 20000 });
  await expectMapAttribution(picker);
  await picker.locator('canvas').click({ position: { x: 150, y: 120 } });
  await expect(page.locator('[data-position-status]')).toContainText('位置を指定済み');
  const marker = picker.locator('.maplibregl-marker');
  const selected = await longitude.inputValue();
  expect(selected).not.toBe('');
  // 長いフォームでは、マウス操作の前にピンを画面内へ移動する。
  await marker.scrollIntoViewIfNeeded();
  const box = await marker.boundingBox();
  const markerX = box.x + box.width / 2;
  const markerY = box.y + box.height / 2;
  await page.mouse.move(markerX, markerY);
  await page.mouse.down();
  await page.mouse.move(markerX + 42, markerY + 16, { steps: 8 });
  await page.mouse.up();
  await expect(longitude).not.toHaveValue(selected);

  const dragged = await longitude.inputValue();
  const draggedLatitude = await latitude.inputValue();
  const canvas = picker.locator('canvas');
  await canvas.scrollIntoViewIfNeeded();
  const canvasBox = await canvas.boundingBox();
  await page.mouse.move(canvasBox.x + 60, canvasBox.y + 70);
  await page.mouse.down();
  await page.mouse.move(canvasBox.x + 110, canvasBox.y + 90, { steps: 8 });
  await page.mouse.up();
  await picker.getByRole('button', { name: '拡大' }).click();
  await expect(longitude).toHaveValue(dragged);
  await expect(latitude).toHaveValue(draggedLatitude);
  await page.route('**/spots/address-lookup', route => {
    const form = new URLSearchParams(route.request().postData());
    expect(form.get('address')).toBe('東京都内の検証用地点');
    expect(form.get('_csrf')).toBeTruthy();
    return route.fulfill({ json: { coordinates: [139.8, 35.6], approximate: true } });
  });
  await lookup.click();
  await expect(longitude).toHaveValue('139.8');
  await expect(latitude).toHaveValue('35.6');
  await expect(page.locator('[data-address-status]')).toContainText('概略位置');

  // サーバー側の検証エラーで再表示されても選択位置を保持する。
  await page.locator('#spot-title').clear();
  await page.locator('[data-spot-form]').evaluate(form => { form.noValidate = true; });
  const create = page.getByRole('button', { name: '釣り場を投稿する', exact: true });
  await expect(create).toHaveAttribute('data-busy-label', '投稿中…');
  await create.click();
  await expect(page.getByText('釣り場の名前を1〜100文字で入力してください。')).toBeVisible();
  await expect(longitude).toHaveValue('139.8');
  await expect(latitude).toHaveValue('35.6');
});

test('所在地で都道府県を補完し、手動選択と矛盾の検証を行う', async ({ page }) => {
  await page.route('**/vendor/maplibre/maplibre-gl-csp.js', route => route.abort());
  const token = await getFormToken(page, '/login');
  const login = await page.request.post('/login', {
    maxRedirects: 0,
    form: { username: 'prefecture-legacy', password, _csrf: token }
  });
  expect(login.status()).toBe(302);
  await fillNewSpotForm(page, 'E2E 都道府県補完');
  const location = page.getByLabel('所在地');
  const prefecture = page.getByLabel('都道府県');
  const status = page.locator('#spot-prefecture-status');

  await prefecture.selectOption('');
  for (const [address, expected] of [
    ['　 北海道札幌市', '北海道'], ['東京都新宿区', '東京都'],
    ['京都府京都市', '京都府'], ['神奈川県横浜市', '神奈川県']
  ]) {
    await location.fill(address);
    await expect(prefecture).toHaveValue(expected);
    await expect(status).toContainText(expected);
  }

  await location.fill('横浜市');
  await expect(prefecture).toHaveValue('');
  await expect(status).toContainText('判定できません');
  await prefecture.selectOption('千葉県');
  await location.fill('　 神奈川県横浜市');
  await expect(prefecture).toHaveValue('千葉県');
  await expect(status).toContainText('神奈川県で始まっています');
  const longitude = page.locator('[data-spot-longitude]');
  const latitude = page.locator('[data-spot-latitude]');
  await longitude.evaluate(input => { input.value = '139.6'; });
  await latitude.evaluate(input => { input.value = '35.4'; });

  const submit = page.getByRole('button', { name: '釣り場を投稿する', exact: true });
  const rejected = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/spots');
  await submit.click();
  expect((await rejected).status()).toBe(400);
  await expect(page.locator('#spot-prefecture-error')).toContainText('神奈川県で始まっています');
  await expect(prefecture).toHaveValue('千葉県');
  await expect(longitude).toHaveValue('139.6');

  await location.fill('検証用の港');
  await expect(prefecture).toHaveValue('千葉県');
  await submit.click();
  await expect(page.getByRole('heading', { name: 'E2E 都道府県補完' })).toBeVisible();
  await expect(page.locator('.spot-detail-facts')).toContainText('千葉県');
  await page.goto('/spots/list?prefecture=千葉県&title=都道府県補完');
  await expect(spotCard(page, 'E2E 都道府県補完')).toBeVisible();
});

test('JavaScriptなしの編集で旧データを保持し、住所変更時だけ矛盾を解消する', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await page.goto('/login');
    await submitLogin(page, 'prefecture-legacy');
    await expect(page).toHaveURL('/');
    await page.goto('/spots/list?prefecture=神奈川県&title=' + encodeURIComponent('[港] 13'));
    await spotCard(page, 'E2E \\[港\\] 13').click();
    await page.getByRole('link', { name: '編集する' }).click();
    const prefecture = page.getByLabel('都道府県');
    const location = page.getByLabel('所在地');
    const save = page.getByRole('button', { name: '変更を保存する' });
    await expect(prefecture).toHaveValue('神奈川県');
    await page.getByLabel('釣り場の名前').fill('E2E 旧データ編集済み');
    await save.click();
    await expect(page.getByRole('heading', { name: 'E2E 旧データ編集済み' })).toBeVisible();
    await expect(page.locator('.spot-detail-facts')).toContainText('神奈川県');

    await page.getByRole('link', { name: '編集する' }).click();
    await location.fill('東京都内の変更地点');
    await save.click();
    await expect(page.locator('#spot-prefecture-error')).toContainText('東京都で始まっています');
    await expect(prefecture).toHaveValue('神奈川県');
    await prefecture.selectOption('東京都');
    await save.click();
    await expect(page.getByRole('heading', { name: 'E2E 旧データ編集済み' })).toBeVisible();
    await expect(page.locator('.spot-detail-facts')).toContainText('東京都');
  } finally {
    await context.close();
  }
});

test('釣り場を登録・編集・削除できる', async ({ page }) => {
  const title = 'E2E 地図で指定した釣り場';
  const editedTitle = 'E2E 編集後の釣り場';
  await openNewSpotForm(page, 'phase4-spot', title);
  const picker = page.getByRole('region', { name: '釣り場の位置指定' });
  const longitude = page.locator('[data-spot-longitude]');
  const latitude = page.locator('[data-spot-latitude]');
  await expect(page.getByRole('button', { name: '住所を検索' })).toBeEnabled({ timeout: 20000 });
  await picker.locator('canvas').click({ position: { x: 150, y: 120 } });
  await expect(page.locator('[data-position-status]')).toContainText('位置を指定済み');
  const savedLongitude = await longitude.inputValue();
  const savedLatitude = await latitude.inputValue();
  await page.getByRole('button', { name: '釣り場を投稿する', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
  const spotUrl = page.url();

  await page.getByRole('link', { name: '編集する' }).click();
  await expect(picker.locator('.maplibregl-marker')).toBeVisible({ timeout: 20000 });
  await expectMapAttribution(picker);
  await expect(longitude).toHaveValue(savedLongitude);
  await expect(latitude).toHaveValue(savedLatitude);
  expect(await page.evaluate(() => window.fishspotCspErrors)).toEqual([]);
  await page.locator('#spot-title').fill(editedTitle);
  await picker.locator('canvas').click({ position: { x: 140, y: 115 } });
  const editedLongitude = await longitude.inputValue();
  const editedLatitude = await latitude.inputValue();
  expect([editedLongitude, editedLatitude]).not.toEqual([savedLongitude, savedLatitude]);
  const update = page.getByRole('button', { name: '変更を保存する' });
  await expect(update).toHaveAttribute('data-busy-label', '保存中…');
  await update.click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(editedTitle);
  await page.getByRole('link', { name: '編集する' }).click();
  await expect(longitude).toHaveValue(editedLongitude);
  await expect(latitude).toHaveValue(editedLatitude);
  await page.goto(spotUrl);

  await page.getByRole('button', { name: '削除する', exact: true }).click();
  const remove = page.getByRole('dialog').getByRole('button', { name: '削除する', exact: true });
  await expect(remove).toHaveAttribute('data-busy-label', '削除中…');
  await remove.click();
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('status').filter({ hasText: '削除が完了しました' })).toBeVisible();
  expect((await page.request.get(spotUrl)).status()).toBe(404);
});

test('レビューを投稿・削除できる', async ({ page }) => {
  const comment = 'E2E レビューを確認します。';
  await register(page, 'phase4-review');
  await openSpot(page);
  await page.getByLabel('コメント').fill(comment);
  const publish = page.getByRole('button', { name: 'レビューを投稿する' });
  await expect(publish).toHaveAttribute('data-busy-label', '投稿中…');
  await publish.click();
  const review = page.getByRole('article').filter({ hasText: comment });
  await expect(review).toBeVisible();
  const remove = review.getByRole('button', { name: 'レビューを削除' });
  await expect(remove).toHaveAttribute('data-busy-label', '削除中…');
  await remove.click();
  await expect(page.getByText('レビューはまだありません。')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const mobileMenu = page.getByRole('navigation', { name: 'モバイルナビゲーション' });
  await mobileMenu.getByRole('button', { name: 'メニュー' }).click();
  await expect(mobileMenu.getByText('phase4-review', { exact: true })).toBeVisible();
  await expect(mobileMenu.locator('[aria-current]')).toHaveCount(0);
});

test('未ログインでも釣り場の不適切な情報を報告できる', async ({ page }) => {
  await openSpot(page);
  const spotUrl = page.url();
  await page.getByRole('link', { name: 'この釣り場の情報を報告する' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('不適切な情報を報告する');
  await page.getByRole('radio', { name: '釣り場の情報が間違っている' }).check();
  const submit = page.getByRole('button', { name: '報告する', exact: true });
  await expect(submit).toHaveAttribute('data-busy-label', '送信中…');
  await submit.click();
  await expect(page).toHaveURL(spotUrl);
  await expect(page.getByText('報告を受け付けました。', { exact: false })).toBeVisible();
});

test('アカウントを削除すると同じ認証情報ではログインできない', async ({ page }) => {
  const username = 'phase4-delete';
  await register(page, username);
  for (const mode of ['username', 'email', 'password']) {
    const form = await page.request.get('/account/' + mode);
    expect(form.status()).toBe(200);
    const html = await form.text();
    expect(html).toContain('data-busy-label="変更中…"');
    expect(html).toContain('aria-controls="currentPassword" aria-pressed="false"');
    if (mode === 'password') {
      expect(html).toContain('aria-controls="newPassword" aria-pressed="false"');
      expect(html).toContain('aria-controls="passwordConfirmation" aria-pressed="false"');
    }
  }
  await page.getByRole('button', { name: /^アカウント / }).click();
  await page.getByRole('link', { name: 'アカウント設定' }).click();
  await page.getByRole('link', { name: 'アカウントの削除', exact: false }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  const deletionPosts = [];
  page.on('request', request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/account/delete') deletionPosts.push(request);
  });
  await page.getByLabel('現在のパスワード', { exact: true }).fill(password);
  const currentPassword = page.locator('#password');
  const toggle = page.getByRole('button', { name: '現在のパスワードの表示切替' });
  await expect(currentPassword).toHaveAttribute('type', 'password');
  await toggle.click();
  await expect(currentPassword).toHaveAttribute('type', 'text');
  await toggle.click();
  await expect(currentPassword).toHaveAttribute('type', 'password');
  await expect(currentPassword).toHaveValue(password);
  expect(deletionPosts).toHaveLength(0);
  await page.locator('#deletion-consent').check();
  const confirm = page.getByRole('button', { name: '最終確認へ' });
  const dialog = page.getByRole('dialog');
  await page.getByLabel('現在のパスワード', { exact: true }).press('Enter');
  await expect(confirm).toBeVisible();
  expect(deletionPosts).toHaveLength(0);
  await confirm.click();
  await dialog.getByRole('button', { name: '戻る' }).click();
  await expect(dialog).toBeHidden();
  expect(deletionPosts).toHaveLength(0);
  await confirm.click();
  const remove = dialog.getByRole('button', { name: 'アカウントを削除する' });
  await expect(remove).toBeEnabled();
  await expect(remove).toHaveAttribute('data-busy-label', '削除中…');
  await remove.dblclick();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('アカウントを削除しました');
  expect(deletionPosts).toHaveLength(1);

  await page.goto('/login');
  await submitLogin(page, username);
  await expect(page).toHaveURL('/login');
  await expect(page.getByText('ユーザー名またはパスワードが正しくありません。')).toBeVisible();
});
