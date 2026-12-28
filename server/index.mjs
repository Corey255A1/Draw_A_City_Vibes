import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApi } from './api.mjs';
import { getCertificate } from './cert.mjs';
import { driveUrl, scanUrl } from './net.mjs';
import { createStatic } from './static.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const port = (name, fallback) => {
  const n = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(n) || n < 1 || n > 65535) throw new Error(`${name} must be a port number`);
  return n;
};
const HTTPS_PORT = port('HTTPS_PORT', 8643);
const HTTP_PORT = port('HTTP_PORT', 8642);
const dataDir = path.resolve(process.env.DATA_DIR ?? path.join(ROOT, 'data'));
const distDir = path.resolve(process.env.DIST_DIR ?? path.join(ROOT, 'dist'));

const getScanUrl = () => scanUrl(HTTPS_PORT);
const api = await createApi({ dataDir, getScanUrl, getDriveUrl: () => driveUrl(HTTP_PORT) });
const serveStatic = createStatic(distDir);
const onRequest = async (req, res) => {
  if (!(await api.handle(req, res))) await serveStatic(req, res);
};

const servers = [https.createServer(await getCertificate(dataDir), onRequest), http.createServer(onRequest)];
const ports = [HTTPS_PORT, HTTP_PORT];
await Promise.all(servers.map((s, i) => new Promise((resolve, reject) => {
  s.once('error', reject);
  s.listen(ports[i], () => resolve());
}))).catch((e) => {
  console.error(e.code === 'EADDRINUSE'
    ? `Port ${e.port} is already in use. Choose others with HTTPS_PORT=... HTTP_PORT=... npm start`
    : e);
  process.exit(1);
});

const phone = getScanUrl();
console.log(`
  Coloring City is running

  City on this PC     http://localhost:${HTTP_PORT}/
  Scan with a phone   ${phone ?? 'no network address found (set LAN_IP=...)'}
  Drive with a phone  ${driveUrl(HTTP_PORT) ?? 'no network address found (set LAN_IP=...)'}
  Print sheets        http://localhost:${HTTP_PORT}/print.html
${phone ? `
  Phones show a certificate warning the first time. Choose Advanced, then continue.
  If a phone cannot get past it: ${phone.replace(/^https/, 'http').replace(`:${HTTPS_PORT}`, `:${HTTP_PORT}`)} (photos only)
` : ''}
  Saved in ${dataDir}
`);

const stop = () => {
  api.close();
  for (const s of servers) { s.close(); s.closeAllConnections(); }
};
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
