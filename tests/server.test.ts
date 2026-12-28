import http from 'node:http';
import http2 from 'node:http2';
import net from 'node:net';
import { mkdtemp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { X509Certificate } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
// @ts-ignore plain JS module
import { createApi, MAX_UPLOAD } from '../server/api.mjs';
// @ts-ignore plain JS module
import { createStatic } from '../server/static.mjs';
// @ts-ignore plain JS module
import { driveUrl, lanAddresses, scanUrl } from '../server/net.mjs';
// @ts-ignore plain JS module
import { getCertificate } from '../server/cert.mjs';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), Buffer.alloc(64)]);
let dir: string, base: string, port: number, server: http.Server, api: any;

async function up(opts = {}) {
  api = await createApi({ dataDir: path.join(dir, 'data'), getScanUrl: () => 'https://x/scan.html', ...opts });
  const files = createStatic(path.join(dir, 'dist'));
  server = http.createServer(async (q, s) => { if (!(await api.handle(q, s))) await files(q, s); });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as any).port;
  base = `http://127.0.0.1:${port}`;
}
async function down() {
  api.close();
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
}
const post = (q: string, body: any = PNG, headers = {}) => fetch(`${base}/api/creations?${q}`, { method: 'POST', body, headers });
const list = async () => (await fetch(`${base}/api/creations`)).json();
/** Sends the path exactly as written; fetch() would tidy up "..". */
const raw = (request: string) => new Promise<string>((resolve) => {
  const s = net.connect(port, '127.0.0.1', () => s.write(`${request} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`));
  let out = '';
  s.on('data', (d) => (out += d)).on('close', () => resolve(out)).on('error', () => resolve(out));
});

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'cc-test-'));
  await mkdir(path.join(dir, 'dist'));
  await writeFile(path.join(dir, 'dist', 'index.html'), '<p>city</p>');
  await writeFile(path.join(dir, 'secret.txt'), 'SECRET');
  await up();
});
afterEach(async () => { await down(); await rm(dir, { recursive: true }); });

describe('creations api', () => {
  it('saves, serves, survives a restart and deletes', async () => {
    const res = await post(`vehicle=car&name=${encodeURIComponent('  Zoomy\n\u0007 Car ' + 'x'.repeat(60))}`);
    expect(res.status).toBe(201);
    const c = await res.json();
    expect(c.name).toMatch(/^Zoomy Car x+$/);
    expect(c.name.length).toBe(40);
    await down(); await up();
    expect(await list()).toEqual([c]);
    const img = await fetch(base + c.textureUrl);
    expect(img.headers.get('content-type')).toBe('image/png');
    expect(img.headers.get('x-content-type-options')).toBe('nosniff');
    expect(Buffer.from(await img.arrayBuffer()).equals(PNG)).toBe(true);
    expect((await fetch(`${base}/api/creations/${c.id}`, { method: 'DELETE' })).status).toBe(200);
    expect((await fetch(`${base}/api/creations/${c.id}`, { method: 'DELETE' })).status).toBe(404);
    expect(await readdir(path.join(dir, 'data', 'creations'))).toEqual([]);
  });

  it('refuses unknown vehicles, non-images and oversized pictures', async () => {
    expect((await post('vehicle=tank')).status).toBe(400);
    expect((await post('vehicle=car', '<script>alert(1)</script>')).status).toBe(415);
    const big = Buffer.concat([PNG, Buffer.alloc(MAX_UPLOAD)]);
    expect((await post('vehicle=car', big)).status).toBe(413);
    expect(await list()).toEqual([]);
  });

  it('stops reading a chunked upload that passes the limit', async () => {
    const status = await new Promise((resolve) => {
      const q = http.request(`${base}/api/creations?vehicle=car`, { method: 'POST' }, (s) => { resolve(s.statusCode); s.resume(); });
      q.on('error', () => {});
      for (let i = 0; i < 10; i++) q.write(Buffer.alloc(1024 * 1024));
    });
    expect(status).toBe(413);
  });

  it('refuses changes from other sites', async () => {
    expect((await post('vehicle=car', PNG, { Origin: 'https://evil.example' })).status).toBe(403);
    expect((await post('vehicle=car', PNG, { Origin: 'null' })).status).toBe(403);
    expect((await post('vehicle=car', PNG, { Origin: base })).status).toBe(201);
  });

  it('accepts same-origin changes over HTTP/2, which the dev server uses', async () => {
    const h2 = http2.createServer((q, s) => void api.handle(q, s));
    await new Promise<void>((r) => h2.listen(0, '127.0.0.1', r));
    const at = `http://127.0.0.1:${(h2.address() as any).port}`;
    const client = http2.connect(at);
    const send = (origin: string, body: Buffer) => new Promise((resolve) => {
      const q = client.request({ ':method': 'POST', ':path': '/api/creations?vehicle=car', origin });
      q.on('response', (h) => resolve(h[':status']));
      q.on('error', () => {});
      q.end(body);
    });
    expect(await send(at, PNG)).toBe(201);
    expect(await send('http://evil.example', PNG)).toBe(403);
    expect(await send(at, Buffer.concat([PNG, Buffer.alloc(MAX_UPLOAD)]))).toBe(413);
    client.destroy();
    h2.close();
  });

  it('caps the number of creations, also for simultaneous uploads', async () => {
    await down(); await up({ maxCreations: 2 });
    const codes = (await Promise.all([1, 2, 3, 4].map(() => post('vehicle=bus')))).map((r) => r.status);
    expect(codes.sort()).toEqual([201, 201, 507, 507]);
  });

  it('skips corrupt entries on start', async () => {
    await post('vehicle=car&name=good');
    const d = path.join(dir, 'data', 'creations');
    await writeFile(path.join(d, 'aaaaaaaaaaaa.json'), '{oops');
    await writeFile(path.join(d, 'bbbbbbbbbbbb.json'), JSON.stringify({ id: '../../../secret', vehicle: 'car', createdAt: 1, ext: 'png' }));
    await writeFile(path.join(d, 'cccccccccccc.json'), JSON.stringify({ id: 'cccccccccccc', vehicle: 'car', createdAt: 1, ext: 'png' }));
    await down(); await up();
    expect((await list()).map((c: any) => c.name)).toEqual(['good']);
  });

  it('streams events and a heartbeat', async () => {
    await down(); await up({ heartbeatMs: 30 });
    const res = await fetch(`${base}/api/events`);
    const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
    let text = '';
    const until = async (s: string) => { while (!text.includes(s)) text += (await reader.read()).value; };
    await until('retry');
    const c = await (await post('vehicle=heli&name=Whirl')).json();
    await until('"added"');
    expect(text).toContain(JSON.stringify({ type: 'added', creation: c }));
    await until(': still here');
    await fetch(`${base}/api/creations/${c.id}`, { method: 'DELETE' });
    await until(JSON.stringify({ type: 'removed', id: c.id }));
    await reader.cancel();
  });
});

describe('driving', () => {
  const A = 'a'.repeat(24), B = 'b'.repeat(24);
  const steer = (id: string, body: object | string, headers = {}) => fetch(`${base}/api/drive/${id}`, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers });
  const make = async () => (await (await post('vehicle=car')).json()).id as string;
  async function listen() {
    const reader = (await fetch(`${base}/api/events`)).body!.pipeThrough(new TextDecoderStream()).getReader();
    let text = '';
    return { until: async (t: string) => { while (!text.includes(t)) text += (await reader.read()).value; }, close: () => reader.cancel() };
  }

  it('relays clean controls to the city and counts the screens', async () => {
    const id = await make();
    expect(await (await steer(id, { driver: A })).json()).toEqual({ screens: 0 });
    const city = await listen();
    expect(await (await steer(id, { driver: A, x: 9, y: -0.123, lift: 'up', boost: 1, honk: true, extra: '<b>' })).json()).toEqual({ screens: 1 });
    await city.until(JSON.stringify({ type: 'drive', id, input: { x: 1, y: -0.12, lift: 0, boost: false }, honk: true }));
    await steer(id, { driver: A, stop: true });
    await city.until(JSON.stringify({ type: 'drive', id, input: null }));
    await city.close();
  });
  it('gives each vehicle one driver, until that driver stops or goes quiet', async () => {
    await down(); await up({ driveTimeoutMs: 80 });
    const id = await make();
    expect((await steer(id, { driver: A })).status).toBe(200);
    expect((await steer(id, { driver: B })).status).toBe(409);
    expect((await steer(id, { driver: B, stop: true })).status).toBe(409);
    await steer(id, { driver: A, stop: true });
    expect((await steer(id, { driver: B })).status).toBe(200);
    await new Promise((r) => setTimeout(r, 200));
    expect((await steer(id, { driver: A })).status).toBe(200);
  });
  it('allows four drivers and refuses bad or foreign requests', async () => {
    const ids = await Promise.all([1, 2, 3, 4, 5].map(make));
    const codes = []; for (const id of ids) codes.push((await steer(id, { driver: A })).status);
    expect(codes).toEqual([200, 200, 200, 200, 429]);
    expect((await steer(ids[0], 'nonsense')).status).toBe(400);
    expect((await steer(ids[0], { driver: '<x>' })).status).toBe(400);
    expect((await steer(ids[0], { driver: A, pad: 'x'.repeat(5000) })).status).toBe(400);
    expect((await steer('ffffffffffffffff', { driver: A })).status).toBe(404);
    expect((await steer(ids[0], { driver: A }, { Origin: 'https://evil.example' })).status).toBe(403);
    await fetch(`${base}/api/creations/${ids[0]}`, { method: 'DELETE' });
    expect((await steer(ids[0], { driver: A })).status).toBe(404);
    expect((await steer(ids[4], { driver: B })).status).toBe(200);
  });
});

it('serves only files inside dist', async () => {
  expect(await (await fetch(`${base}/`)).text()).toContain('city');
  for (const p of ['/../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/..%5csecret.txt', '//../secret.txt', '/api/creations/..%2f..%2fsecret/texture', '/%00', '/%zz']) {
    const out = await raw(`GET ${p}`);
    expect(out, p).toMatch(/^HTTP\/1\.1 40[04]/);
    expect(out).not.toContain('SECRET');
  }
});

it('picks the real network interface for phones', () => {
  const v4 = (address: string) => [{ family: 'IPv4', internal: false, address }];
  const nics: any = { lo: [{ family: 'IPv4', internal: true, address: '127.0.0.1' }], docker0: v4('172.17.0.1'), 'br-1': v4('172.18.0.1'), wlan0: v4('192.168.1.5') };
  expect(lanAddresses(nics)).toEqual(['192.168.1.5']);
  expect(scanUrl(8643, {}, nics)).toBe('https://192.168.1.5:8643/scan.html');
  expect(scanUrl(8643, { LAN_IP: '10.0.0.9' }, nics)).toBe('https://10.0.0.9:8643/scan.html');
  expect(scanUrl(8643, {}, {})).toBeNull();
  expect(driveUrl(8642, {}, nics)).toBe('http://192.168.1.5:8642/drive.html');
  expect(driveUrl(8642, { SCAN_URL: 'https://city.example/play/scan.html' }, nics)).toBe('https://city.example/play/drive.html');
  expect(driveUrl(8642, {}, {})).toBeNull();
});

it('reuses the certificate until an address changes', async () => {
  const a = await getCertificate(dir, ['192.168.1.5']);
  const x = new X509Certificate(a.cert);
  expect(x.checkIP('192.168.1.5')).toBeTruthy();
  expect(x.checkHost('localhost')).toBeTruthy();
  expect((await getCertificate(dir, ['192.168.1.5'])).cert).toBe(a.cert);
  expect((await getCertificate(dir, ['192.168.1.6'])).cert).not.toBe(a.cert);
});
