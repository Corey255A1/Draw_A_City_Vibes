import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, expect, test, type Page } from '@playwright/test';

const OUT = process.env.SCAN_SHOTS ?? 'test-results/scan-shots';
// These import modules from source, so they need the dev server that e2e/scan.config.ts starts.
test.skip(!process.env.SCAN_DEV, 'run with: npx playwright test -c e2e/scan.config.ts');
mkdirSync(OUT, { recursive: true });
const GPU = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];

/** Colors the real printable page in the browser and photographs it; returns a JPEG data URL. */
async function takePhoto(page: Page, vehicle: string, opts: object): Promise<string> {
  return page.evaluate(async ([vehicle, opts]) => {
    const load = (p: string) => import(/* @vite-ignore */ p);
    const { loadTemplate, assetUrl } = await load('/src/shared/loadTemplate.ts');
    const { colorizeRegions } = await load('/src/shared/demoTexture.ts');
    const { renderSheet } = await load('/src/print/renderSheet.ts');
    const { TEX_RECT } = await load('/src/shared/template.ts');
    const { photograph } = await load('/tests/scan-sim.ts');
    const loaded = await loadTemplate(vehicle), lines = new Image();
    lines.src = assetUrl(`assets/sheets/${vehicle}_lines.png`);
    await lines.decode();
    const sheet = document.createElement('canvas'), s = 10;
    renderSheet(sheet, loaded.template, lines, s);
    const art = colorizeRegions(loaded), layer = document.createElement('canvas');
    layer.width = art.width; layer.height = art.height;
    layer.getContext('2d')!.putImageData(new ImageData(art.data, art.width, art.height), 0, 0);
    const c = sheet.getContext('2d')!;
    c.globalCompositeOperation = 'multiply';
    c.drawImage(layer, TEX_RECT.x * s, TEX_RECT.y * s, TEX_RECT.w * s, TEX_RECT.h * s);
    const { photo } = photograph(c.getImageData(0, 0, sheet.width, sheet.height), opts);
    sheet.width = photo.width; sheet.height = photo.height;
    c.putImageData(new ImageData(photo.data, photo.width, photo.height), 0, 0);
    return sheet.toDataURL('image/jpeg', 0.92);
  }, [vehicle, opts] as const);
}

const bytes = (url: string) => Buffer.from(url.split(',')[1], 'base64');

async function openIn(page: Page): Promise<void> {
  await page.goto('/print.html');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true');
  await page.evaluate(async () => {
    const { openScanner } = await import(/* @vite-ignore */ '/src/scan/ScanUI.ts' as string);
    const w = window as unknown as Record<string, unknown>;
    w.sent = [];
    w.scanner = openScanner({
      host: document.body, onClose: () => { w.closedScanner = true; },
      onSend: async (r: { blob: Blob }) => { (w.sent as unknown[]).push({ ...r, type: r.blob.type, size: r.blob.size }); },
    });
  });
}

test('print page shows every sheet and prints one Letter page each', async ({ page }) => {
  await page.goto('/print.html');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true');
  const n = await page.locator('article').count();
  expect(n).toBeGreaterThan(0);
  await page.screenshot({ path: `${OUT}/print.png`, fullPage: true });
  await page.evaluate(() => { window.print = () => { (window as unknown as { printed: boolean }).printed = true; }; });
  await page.getByRole('button', { name: 'Print all' }).click();
  await page.waitForFunction(() => (window as unknown as { printed?: boolean }).printed, null, { timeout: 60_000 });
  const pdf = await page.pdf({ path: `${OUT}/sheets.pdf`, preferCSSPageSize: true });
  expect(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)).toHaveLength(n);
});

test('sheet viewer opens, steps, prints only that sheet and links directly', async ({ page }) => {
  await page.goto('/print.html');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true');
  await page.getByRole('button', { name: 'View the Car sheet' }).click();
  await expect(page.locator('#view-title')).toHaveText('Car');
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#view-title')).toHaveText('Hot Air Balloon');
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('#view-title')).toHaveText('Truck');
  await page.screenshot({ path: `${OUT}/viewer.png` });
  await page.evaluate(() => { window.print = () => { (window as unknown as { printed: boolean }).printed = true; }; });
  await page.getByRole('button', { name: 'Print this sheet' }).click();
  await page.waitForFunction(() => (window as unknown as { printed?: boolean }).printed);
  const pdf = await page.pdf({ path: `${OUT}/one.pdf`, preferCSSPageSize: true });
  expect(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)).toHaveLength(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('#viewer')).toBeHidden();
  await page.goto('/print.html#bus');
  await page.reload();
  await expect(page.locator('#view-title')).toHaveText('Bus');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: `${OUT}/viewer-phone.png` });
});

test('photo upload: phone, landscape sheet, name with markup, send', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await openIn(page);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/phone-nocamera.png` });
  // A bad picture first: the message must be friendly and the flow must recover.
  const input = page.locator('.scan input[type=file]');
  const blank = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 400; return c.toDataURL('image/jpeg'); });
  await input.setInputFiles({ name: 'a.jpg', mimeType: 'image/jpeg', buffer: bytes(blank) });
  await expect(page.locator('.scan-empty p')).toContainText('square code');
  const photo = bytes(await takePhoto(page, 'car', { rotate: 84, width: 1512, height: 2016 }));
  writeFileSync(`${OUT}/photo-car.jpg`, photo);
  await input.setInputFiles({ name: 'b.jpg', mimeType: 'image/jpeg', buffer: photo });
  await expect(page.getByRole('heading', { name: 'Your car is ready!' })).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(2000);
  await page.screenshot({ path: `${OUT}/phone-result.png` });
  await page.getByLabel('Give it a name').fill('<b>Zoom</b>');
  await page.getByRole('button', { name: 'Send to city' }).click();
  await expect(page.locator('.scan-empty p')).toContainText('Sent!');
  const sent = await page.evaluate(() => (window as unknown as { sent: { vehicle: string; name: string; type: string; size: number }[] }).sent);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ vehicle: 'car', name: '<b>Zoom</b>', type: 'image/webp' });
  console.log('texture upload bytes', sent[0].size);
  await ctx.close();
});

test('live camera captures by itself, does not resend, and stops on close', async ({ page, baseURL }) => {
  await page.goto('/print.html');
  const url = await takePhoto(page, 'car', { width: 1280, height: 720, rotate: -4 });
  // One-frame YUV 4:2:0 video, looped by Chromium's fake camera.
  const rgba = Buffer.from(await page.evaluate(async (u) => {
    const i = new Image(); i.src = u; await i.decode();
    const c = document.createElement('canvas'); c.width = 1280; c.height = 720;
    const x = c.getContext('2d')!; x.drawImage(i, 0, 0);
    const d = x.getImageData(0, 0, 1280, 720).data; let s = '';
    for (let k = 0; k < d.length; k += 32768) s += String.fromCharCode(...d.subarray(k, k + 32768));
    return btoa(s);
  }, url), 'base64');
  const W = 1280, H = 720, y = Buffer.alloc(W * H), cb = Buffer.alloc((W * H) / 4), cr = Buffer.alloc((W * H) / 4);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const k = (j * W + i) * 4, r = rgba[k], g = rgba[k + 1], b = rgba[k + 2];
    y[j * W + i] = 16 + 0.257 * r + 0.504 * g + 0.098 * b;
    if (!(i & 1) && !(j & 1)) { const q = (j / 2) * (W / 2) + i / 2; cb[q] = 128 - 0.148 * r - 0.291 * g + 0.439 * b; cr[q] = 128 + 0.439 * r - 0.368 * g - 0.071 * b; }
  }
  const frame = Buffer.concat([Buffer.from('FRAME\n'), y, cb, cr]);
  writeFileSync(`${OUT}/cam.y4m`, Buffer.concat([Buffer.from(`YUV4MPEG2 W${W} H${H} F15:1 Ip A1:1 C420jpeg\n`), ...Array(8).fill(frame)]));
  const cam = await chromium.launch({ args: [...GPU, '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${resolve(OUT, 'cam.y4m')}`] });
  const p = await cam.newPage({ baseURL, viewport: { width: 1100, height: 720 } });
  p.on('console', (m) => { if (m.type() === 'error') console.log('console:', m.text()); });
  await openIn(p);
  await p.waitForFunction(() => /Hold still/.test(document.querySelector('.scan-hint')!.textContent!), null, { timeout: 30_000 });
  await p.screenshot({ path: `${OUT}/live.png` });
  await expect(p.getByRole('heading', { name: 'Your car is ready!' })).toBeVisible({ timeout: 30_000 });
  await p.waitForTimeout(1500);
  await p.screenshot({ path: `${OUT}/live-result.png` });
  await p.getByRole('button', { name: 'Send to city' }).click();
  await expect(p.locator('.scan-hint')).toContainText('Sent!');
  // The same sheet is still in view: it must not be captured again.
  await p.waitForTimeout(5000);
  await expect(p.locator('.scan-hint')).toContainText('Sent!');
  const track = await p.evaluate(() => { const v = document.querySelector<HTMLVideoElement>('.scan video')!; const t = (v.srcObject as MediaStream).getTracks()[0]; (window as unknown as { t: MediaStreamTrack }).t = t; return t.readyState; });
  expect(track).toBe('live');
  await p.getByRole('button', { name: 'Close scanner' }).click();
  expect(await p.evaluate(() => { const w = window as unknown as { t: MediaStreamTrack; closedScanner: boolean; sent: unknown[] }; return [w.t.readyState, w.closedScanner, w.sent.length, document.querySelector('.scan')]; })).toEqual(['ended', true, 1, null]);
  await cam.close();
});

test('model panels match the sheet', async ({ page }) => {
  await page.goto('/print.html');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true');
  await page.evaluate(async () => {
    const load = (p: string) => import(/* @vite-ignore */ p);
    const { VehicleFactory } = await load('/src/vehicles/VehicleFactory.ts');
    const { makeDemoTexture } = await load('/src/shared/demoTexture.ts');
    const { loadTemplate, assetUrl } = await load('/src/shared/loadTemplate.ts');
    const { VEHICLE_IDS } = await load('/src/shared/types.ts');
    const { TestStage } = await load('/e2e/scan-stage.ts');
    document.body.replaceChildren();
    for (const id of VEHICLE_IDS) {
      let loaded; try { loaded = await loadTemplate(id); } catch { continue; }
      const lines = new Image(); lines.src = assetUrl(`assets/sheets/${id}_lines.png`); await lines.decode();
      const tex = makeDemoTexture(loaded, undefined, lines) as HTMLCanvasElement;
      // Arrow and letter on both sides and the nose: readable on the model only if nothing is mirrored.
      const c = tex.getContext('2d')!; c.fillStyle = '#000'; c.font = '900 90px sans-serif'; c.textAlign = 'center';
      for (const p of loaded.template.panels) c.fillText(p.name === 'top' ? 'TOP' : p.name.toUpperCase().slice(0, 5), p.rect[0] + p.rect[2] / 2, p.rect[1] + p.rect[3] * 0.62);
      await TestStage.show(id, tex, VehicleFactory);
    }
    document.body.dataset.done = 'true';
  });
  await page.setViewportSize({ width: 1500, height: 900 });
  await page.screenshot({ path: `${OUT}/models.png`, fullPage: true });
});
