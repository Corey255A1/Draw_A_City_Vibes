import { mkdirSync, readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const OUT = 'test-results/drive';
mkdirSync(OUT, { recursive: true });
const status = (p: Page) => p.locator('#follow-status');

test('two phones drive at once, let go, and the city window can be driven too', async ({ page, browser, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`city: ${e.message}`));
  const H = { Origin: baseURL! };
  for (const c of await (await page.request.get('/api/creations')).json()) await page.request.delete(`/api/creations/${c.id}`, { headers: H });
  const add = async (vehicle: string, name: string) => (await (await page.request.post(`/api/creations?vehicle=${vehicle}&name=${name}`, { data: readFileSync(`e2e/fixtures/${vehicle}.jpg`), headers: { ...H, 'Content-Type': 'image/jpeg' } })).json()).id as string;
  const car = await add('car', 'Zoomy'), heli = await add('heli', 'Whirly');

  const phone = async (hash = '') => {
    const ctx = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(`phone: ${e.message}`));
    await p.goto(`/drive.html${hash}`); await expect(p.locator('body')).toHaveAttribute('data-ready', 'server'); return p;
  };
  // Without a big screen the phone says so.
  const one = await phone();
  await expect(one.locator('.car')).toHaveCount(2);
  await one.waitForTimeout(700); await one.screenshot({ path: `${OUT}/phone-pick.png` });
  await one.getByRole('button', { name: 'Zoomy' }).click();
  await expect(one.locator('#drive-note')).toContainText('big screen');

  await page.setViewportSize({ width: 960, height: 540 });
  await page.goto('/?seed=5');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'server', { timeout: 120_000 });
  await expect(one.locator('#drive-note')).toContainText('Push the stick', { timeout: 15_000 });
  await expect(page.locator('#follow-name')).toHaveText('Zoomy', { timeout: 60_000 });
  await expect(status(page)).toHaveText('Somebody is driving!', { timeout: 30_000 });

  // A real finger drag on the stick.
  const box = (await one.locator('.stick').boundingBox())!, cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  await one.mouse.move(cx, cy); await one.mouse.down(); await one.mouse.move(cx + 20, cy - 90, { steps: 4 });
  await page.waitForTimeout(3000);
  await one.screenshot({ path: `${OUT}/phone-car.png` }); await page.screenshot({ path: `${OUT}/city-one.png` });

  // Second phone: the car is taken, the helicopter is free.
  const two = await phone(`#${car}`);
  await expect(two.locator('#pick-note')).toContainText('Somebody else is driving', { timeout: 10_000 });
  await two.getByRole('button', { name: 'Whirly' }).click();
  await expect(page.locator('body')).toHaveClass(/split/, { timeout: 30_000 });
  await two.keyboard.down('e'); await page.waitForTimeout(3000);
  await two.screenshot({ path: `${OUT}/phone-heli.png` }); await page.screenshot({ path: `${OUT}/city-two.png` });
  await two.keyboard.up('e');

  await two.getByRole('button', { name: 'Stop' }).click();
  await expect(page.locator('body')).not.toHaveClass(/split/, { timeout: 15_000 });
  await one.mouse.up();
  await one.context().close();   // walking away without pressing Stop
  await expect(status(page)).not.toHaveText('Somebody is driving!', { timeout: 30_000 });

  // On the big screen itself.
  await page.locator('#btn-drive').click();
  await expect(page.locator('#drive-dialog')).toBeVisible();
  await page.screenshot({ path: `${OUT}/dialog.png` });
  await page.getByRole('button', { name: 'Drive on this screen' }).click();
  await expect(status(page)).toHaveText('Somebody is driving!');
  await page.keyboard.down('ArrowUp'); await page.waitForTimeout(2500);
  await page.screenshot({ path: `${OUT}/city-local.png` });
  // Steering keys must not turn the camera as well: 0 is straight down.
  expect(Number(await page.locator('#local-drive').getAttribute('data-tilt'))).toBeGreaterThan(0.8);
  await page.keyboard.up('ArrowUp');
  await page.getByRole('button', { name: 'Stop driving' }).click();
  await expect(status(page)).not.toHaveText('Somebody is driving!');
  await expect(page.locator('#bar')).toBeVisible();
  expect(heli).toBeTruthy(); expect(errors).toEqual([]);
});
