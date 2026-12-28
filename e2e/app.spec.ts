import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
// @ts-ignore plain JS module
import { createStatic } from '../server/static.mjs';

const HTTPS = 5186, HTTP = 5187, STATIC = 5188;
const app = `https://localhost:${HTTPS}/`;
const dist = 'test-results/dist'; // built by playwright.config.ts
let dir: string, server: ChildProcess;

async function startServer() {
  server = spawn('node', ['server/index.mjs'], {
    env: { ...process.env, HTTPS_PORT: String(HTTPS), HTTP_PORT: String(HTTP), DATA_DIR: path.join(dir, 'data'), DIST_DIR: dist },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise<void>((resolve, reject) => {
    server.stdout!.on('data', (d) => { if (String(d).includes('is running')) resolve(); });
    server.once('exit', (c) => reject(new Error(`server exited with ${c}`)));
  });
}
async function stopServer() {
  const gone = new Promise((r) => server.once('exit', r));
  server.kill('SIGTERM');
  await gone;
}

/** A plausible scan: every colorable region of the sheet in one bright color. */
async function coloredSheet(page: Page, color = '#2f9e6e'): Promise<Buffer> {
  const url = await page.evaluate((c) => {
    const k = document.createElement('canvas');
    k.width = 2048; k.height = 1531;
    const x = k.getContext('2d')!;
    x.fillStyle = c; x.fillRect(0, 0, k.width, k.height);
    x.fillStyle = '#ffd23f';
    for (let i = 0; i < 2048; i += 160) x.fillRect(i, 0, 60, 1531);
    return k.toDataURL('image/webp', 0.9);
  }, color);
  return Buffer.from(url.split(',')[1], 'base64');
}
const send = async (page: Page, vehicle: string, name: string) => {
  const res = await page.request.post(`${app}api/creations?vehicle=${vehicle}&name=${encodeURIComponent(name)}`, { data: await coloredSheet(page), headers: { 'Content-Type': 'image/webp' } });
  expect(res.status()).toBe(201);
  return res.json();
};
const ready = (page: Page, mode: string) => expect(page.locator('body')).toHaveAttribute('data-ready', mode, { timeout: 60_000 });

test.beforeAll(async () => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'cc-e2e-'));
  await startServer();
});
test.afterAll(async () => { await stopServer(); rmSync(dir, { recursive: true, force: true }); });

test('a scan from another device arrives, survives a restart and can be deleted', async ({ page, browser }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 810 });
  await page.goto(app);
  await ready(page, 'server');
  await expect(page.locator('#phone')).toBeVisible();
  await page.screenshot({ path: 'test-results/app-city.png' });

  const phone = await (await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
  phone.on('pageerror', (e) => errors.push(e.message));
  await phone.goto(`${app}scan.html`);
  await ready(phone, 'server');
  await phone.screenshot({ path: 'test-results/app-phone-scan.png' });

  await send(phone, 'car', '<b>Zoomy</b>');
  await expect(page.locator('#follow-name')).toHaveText('<b>Zoomy</b>', { timeout: 30_000 });
  await expect(page.locator('#follow-img')).toHaveAttribute('src', /^data:image\/png/);
  await page.waitForTimeout(3000);
  await page.screenshot({ path: 'test-results/app-arrival.png' });

  await stopServer();
  await startServer();
  await send(phone, 'car', 'After restart');
  await expect(page.locator('#follow-name')).toHaveText('After restart', { timeout: 40_000 });

  await page.reload();
  await ready(page, 'server');
  await page.click('#btn-gallery');
  await expect(page.locator('.card')).toHaveCount(2);
  await expect(page.locator('.card .state.out')).toHaveCount(2, { timeout: 30_000 });
  await page.getByRole('button', { name: 'Delete <b>Zoomy</b>' }).click();
  await page.getByRole('button', { name: 'Delete forever' }).click();
  await expect(page.locator('.card')).toHaveCount(1);
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/app-gallery.png' });
  await page.getByRole('button', { name: 'Follow After restart' }).click();
  await expect(page.locator('#follow-name')).toHaveText('After restart');
  await expect(page.locator('#camera-label')).toHaveText('Follow');

  await phone.goto(app);
  await ready(phone, 'server');
  await phone.waitForTimeout(3000);
  await phone.screenshot({ path: 'test-results/app-phone-city.png' });
  expect(errors).toEqual([]);
});

test('works without a server and keeps creations in the browser', async ({ page, context }) => {
  // A static host in a subfolder that answers unknown addresses with its own page.
  const files = createStatic(dist);
  const html = readFileSync(path.join(dist, 'index.html'));
  const host = http.createServer((q, s) => {
    if (!q.url!.startsWith('/city/') || q.url!.startsWith('/city/api')) { s.writeHead(200, { 'Content-Type': 'text/html' }); return s.end(html); }
    q.url = q.url!.slice(5);
    void files(q, s);
  });
  await new Promise<void>((r) => host.listen(STATIC, r));
  try {
    const at = `http://localhost:${STATIC}/city/`;
    await page.goto(at);
    await ready(page, 'standalone');
    await expect(page.locator('#phone')).toBeHidden();
    const image = (await coloredSheet(page)).toString('base64');

    // Second tab writes the way the scan page does; the first hears about it.
    const other = await context.newPage();
    await other.goto(`${at}scan.html`);
    await ready(other, 'standalone');
    await other.evaluate(async (b64) => {
      const image = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer;
      const db = await new Promise<IDBDatabase>((r) => { const q = indexedDB.open('coloring-city', 1); q.onsuccess = () => r(q.result); });
      const tx = db.transaction('creations', 'readwrite');
      tx.objectStore('creations').add({ id: 'aabbccdd11223344', vehicle: 'car', name: 'Homebody', createdAt: Date.now(), image, type: 'image/webp' });
      await new Promise((r) => (tx.oncomplete = r));
      new BroadcastChannel('coloring-city').postMessage({ type: 'added', id: 'aabbccdd11223344' });
    }, image);
    await expect(page.locator('#follow-name')).toHaveText('Homebody', { timeout: 30_000 });

    await page.reload();
    await ready(page, 'standalone');
    await page.click('#btn-gallery');
    await expect(page.locator('.card h3')).toHaveText('Homebody');
    await expect(page.locator('.card img')).toHaveAttribute('src', /^data:image\/png/);
    await page.getByRole('button', { name: 'Delete Homebody' }).click();
    await page.getByRole('button', { name: 'Delete forever' }).click();
    await expect(page.locator('#gallery-empty')).toBeVisible();
    await page.reload();
    await ready(page, 'standalone');
    await expect(page.locator('#hint')).toBeVisible();
  } finally {
    host.closeAllConnections();
    host.close();
  }
});
