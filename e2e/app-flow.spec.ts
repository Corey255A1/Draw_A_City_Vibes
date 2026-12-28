import { mkdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// The whole path with nothing stubbed: photo of a colored sheet -> scan page -> Send -> server -> city.
// Fixtures are simulated photos (perspective, shadow, warm cast, noise) of colored-in sheets.
const VEHICLES = ['car', 'truck', 'bus', 'plane', 'heli', 'balloon'];
mkdirSync('test-results/flow', { recursive: true });

test('every colored sheet becomes a vehicle in the city', async ({ page, browser, baseURL }) => {
  test.setTimeout(900_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`city: ${e.message}`));
  for (const c of await (await page.request.get('/api/creations')).json()) {
    await page.request.delete(`/api/creations/${c.id}`, { headers: { Origin: baseURL! } });
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/?seed=7');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'server', { timeout: 120_000 });

  const phone = await (await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
  phone.on('pageerror', (e) => errors.push(`phone: ${e.message}`));
  for (const v of VEHICLES) {
    await phone.goto('/scan.html');
    await phone.locator('.scan input[type=file]').setInputFiles(`e2e/fixtures/${v}.jpg`);
    await expect(phone.getByRole('button', { name: 'Send to city' })).toBeVisible({ timeout: 90_000 });
    await phone.getByLabel('Give it a name').fill(`My ${v}`);
    await phone.waitForTimeout(800);
    await phone.screenshot({ path: `test-results/flow/${v}-phone.png` });
    await phone.getByRole('button', { name: 'Send to city' }).click();
    await expect(phone.getByText('Look at the big screen!')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('#follow-name')).toHaveText(`My ${v}`, { timeout: 90_000 });
    await page.waitForTimeout(12_000);
    await page.screenshot({ path: `test-results/flow/${v}-city.png` });
  }
  expect(await (await page.request.get('/api/creations')).json()).toHaveLength(6);
  expect(errors).toEqual([]);
});
