const { test, expect } = require('@playwright/test');

const email = 'sololio.app@gmail.com';

for (const viewport of [
  { width: 1280, height: 800, menuName: '共通メニュー' },
  { width: 390, height: 844, menuName: 'メニュー' }
]) {
  test(`ログイン前に問い合わせ窓口へ進める (${viewport.width}px)`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto('/terms');
    await expect(page.getByRole('article')).toContainText('FishSpot運営');
    await expect(page.getByRole('article').getByRole('link', { name: email })).toHaveAttribute('href', 'mailto:' + email);
    await page.getByRole('button', { name: viewport.menuName, exact: true }).click();
    await page.getByRole('link', { name: 'お問い合わせ', exact: true }).click();
    await expect(page).toHaveURL('/contact');
    await expect(page.getByRole('heading', { name: 'お問い合わせ', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: email })).toHaveAttribute('href', 'mailto:' + email);
    await expect(page.getByRole('button', { name: '送信する' })).toBeDisabled();
    await page.goto('/privacy');
    await expect(page.getByRole('article')).toContainText('バージョン 1.2');
    await expect(page.getByRole('article').getByRole('link', { name: email })).toHaveAttribute('href', 'mailto:' + email);
  });
}
