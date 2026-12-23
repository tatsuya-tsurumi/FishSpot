const { test, expect } = require('@playwright/test');

const tokyoSpot = 'E2E 東京の釣り場';
const chibaSpot = 'E2E 千葉の釣り場';
const password = 'FishSpot-e2e-test-only-2026';
const blankTile = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==',
  'base64'
);

test.beforeEach(async ({ page }) => {
  // 背景タイルへの外部アクセスを避け、Leaflet本体と地図操作は実際に動かす。
  await page.route('https://cyberjapandata.gsi.go.jp/xyz/std/**', route =>
    route.fulfill({ contentType: 'image/png', body: blankTile })
  );
});

const spotCard = (page, title) => page.getByRole('link', { name: new RegExp(title) });

async function openSpot(page) {
  await page.goto('/spots/list');
  await spotCard(page, tokyoSpot).click();
  await expect(page.getByRole('heading', { name: tokyoSpot, exact: true })).toBeVisible();
}

async function register(page, username) {
  await page.goto('/register');
  await page.locator('#username').fill(username);
  await page.locator('#email').fill(`${username}@example.com`);
  await page.locator('#password').fill(password);
  await page.locator('#passwordConfirmation').fill(password);
  await page.locator('#registration-consent').check();
  await page.getByRole('button', { name: '無料登録', exact: true }).click();
  await expect(page.getByRole('button', { name: 'アカウント', exact: true })).toBeVisible();
}

async function submitLogin(page, username) {
  await page.locator('#username').fill(username);
  await page.locator('#password').fill(password);
  await page.getByRole('button', { name: 'ログイン', exact: true }).click();
}

async function logout(page) {
  await page.getByRole('button', { name: 'アカウント', exact: true }).click();
  await page.getByRole('button', { name: 'ログアウト', exact: true }).click();
  await expect(page.locator('.header-account').getByRole('link', { name: 'ログイン' })).toBeVisible();
}

test('トップ・一覧・地図・詳細を閲覧できる', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('FishSpot。');
  await page.getByRole('link', { name: '一覧を見る' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('釣り場を探す');
  await expect(spotCard(page, tokyoSpot)).toBeVisible();
  await page.getByRole('link', { name: '地図で見る' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('地図で釣り場を探す');
  const map = page.getByRole('region', { name: '釣り場の地図' });
  await expect(map.getByRole('link', { name: '地理院タイル（標準地図）' })).toBeVisible();
  await expect(map.locator('.leaflet-marker-icon').first()).toBeVisible();
  await spotCard(page, tokyoSpot).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(tokyoSpot);
  await expect(page.getByRole('region', { name: '釣り場の位置' }).locator('.leaflet-marker-icon')).toBeVisible();
});

test('都道府県・魚種で検索し、地図に条件を引き継げる', async ({ page }) => {
  await page.goto('/spots/list');
  const prefecture = page.getByLabel('都道府県');
  const fish = page.getByLabel('対象魚');
  const search = page.getByRole('button', { name: '検索', exact: true });

  await prefecture.selectOption('東京都');
  await search.click();
  await expect(spotCard(page, tokyoSpot)).toBeVisible();
  await expect(spotCard(page, chibaSpot)).toHaveCount(0);

  await prefecture.selectOption('');
  await fish.fill('シロギス');
  await search.click();
  await expect(spotCard(page, chibaSpot)).toBeVisible();
  await expect(spotCard(page, tokyoSpot)).toHaveCount(0);

  await prefecture.selectOption('東京都');
  await search.click();
  await expect(page.getByText(/検索結果\s*0\s*件/)).toBeVisible();

  await prefecture.selectOption('千葉県');
  await search.click();
  await expect(page.getByText(/検索結果\s*1\s*件/)).toBeVisible();
  await page.getByRole('link', { name: '地図で見る' }).click();
  await expect(prefecture).toHaveValue('千葉県');
  await expect(fish).toHaveValue('シロギス');
  await expect(spotCard(page, chibaSpot)).toBeVisible();
  await expect(spotCard(page, tokyoSpot)).toHaveCount(0);
});

test('登録・ログアウト・ログインとログイン後の遷移', async ({ page }) => {
  const username = 'phase4-login';
  await register(page, username);
  await logout(page);

  await page.goto('/login');
  await submitLogin(page, username);
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('button', { name: 'アカウント', exact: true })).toBeVisible();
  await logout(page);

  // 認証が必要な画面を開いた場合は、その画面へ戻る。
  await page.goto('/spots/new');
  await expect(page).toHaveURL('/login');
  await submitLogin(page, username);
  await expect(page).toHaveURL('/spots/new');
});

test('釣り場を登録・編集・削除できる', async ({ page }) => {
  const title = 'E2E 地図で指定した釣り場';
  const editedTitle = 'E2E 編集後の釣り場';
  await register(page, 'phase4-spot');
  await page.goto('/spots/new');
  await page.locator('#spot-title').fill(title);
  await page.getByLabel('都道府県').selectOption('東京都');
  await page.locator('#spot-location').fill('東京都内の検証用地点');
  await page.getByLabel('釣り場の種類').selectOption('port');
  await page.locator('#spot-description').fill('Playwrightで登録する検証専用の釣り場です。');
  const picker = page.getByRole('region', { name: '釣り場の位置指定' });
  await expect(picker).toHaveClass(/leaflet-container/);
  await picker.click({ position: { x: 150, y: 120 } });
  await expect(page.locator('[data-position-status]')).toContainText('位置を指定済み');
  await page.getByRole('button', { name: '釣り場を投稿する', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
  const spotUrl = page.url();

  await page.getByRole('link', { name: '編集する' }).click();
  await page.locator('#spot-title').fill(editedTitle);
  await page.getByRole('button', { name: '変更を保存する' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(editedTitle);

  await page.getByRole('button', { name: '削除する', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: '削除する', exact: true }).click();
  await expect(page).toHaveURL('/spots');
  expect((await page.request.get(spotUrl)).status()).toBe(404);
});

test('レビューを投稿・削除できる', async ({ page }) => {
  const comment = 'E2E レビューを確認します。';
  await register(page, 'phase4-review');
  await openSpot(page);
  await page.getByLabel('コメント').fill(comment);
  await page.getByRole('button', { name: 'レビューを投稿する' }).click();
  const review = page.getByRole('article').filter({ hasText: comment });
  await expect(review).toBeVisible();
  await review.getByRole('button', { name: 'レビューを削除' }).click();
  await expect(page.getByText('レビューはまだありません。')).toBeVisible();
});

test('未ログインでも釣り場の不適切な情報を報告できる', async ({ page }) => {
  await openSpot(page);
  const spotUrl = page.url();
  await page.getByRole('link', { name: 'この釣り場の情報を報告する' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('不適切な情報を報告する');
  await page.getByRole('radio', { name: '釣り場の情報が間違っている' }).check();
  await page.getByRole('button', { name: '報告する', exact: true }).click();
  await expect(page).toHaveURL(spotUrl);
  await expect(page.getByText('報告を受け付けました。', { exact: false })).toBeVisible();
});

test('アカウントを削除すると同じ認証情報ではログインできない', async ({ page }) => {
  const username = 'phase4-delete';
  await register(page, username);
  await page.getByRole('button', { name: 'アカウント', exact: true }).click();
  await page.getByRole('link', { name: 'アカウント設定' }).click();
  await page.getByRole('link', { name: 'アカウントの削除', exact: false }).click();
  await page.getByLabel('現在のパスワード', { exact: true }).fill(password);
  await page.locator('#deletion-consent').check();
  await page.getByRole('button', { name: '最終確認へ' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'アカウントを削除する' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('アカウントを削除しました');

  await page.goto('/login');
  await submitLogin(page, username);
  await expect(page).toHaveURL('/login');
  await expect(page.getByText('ユーザー名またはパスワードが正しくありません。')).toBeVisible();
});
