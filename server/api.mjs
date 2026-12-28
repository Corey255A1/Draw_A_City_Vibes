import { createReadStream } from 'node:fs';
import { CreationFiles, ID_RE, StoreFullError, TYPES, VEHICLES, sniffImage } from './store.mjs';

export const MAX_UPLOAD = 8 * 1024 * 1024;
export const MAX_DRIVERS = 4; // as many as the split screen shows

const json = (res, status, body, headers = {}) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
  res.end(JSON.stringify(body));
};
const fail = (res, status, error, headers) => json(res, status, { error }, headers);

/** Other websites open in a browser on this network must not be able to post or delete. */
function sameOrigin(req) {
  if (req.headers['sec-fetch-site'] === 'cross-site') return false;
  const origin = req.headers.origin;
  if (origin === undefined) return true; // not a browser cross-site request
  const host = req.headers[':authority'] ?? req.headers.host; // HTTP/2 has no Host header
  try { return new URL(origin).host === host; } catch { return false; }
}

/** Resolves null as soon as the body passes the limit. */
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    if (Number(req.headers['content-length']) > limit) return resolve(null);
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { req.removeAllListeners('data'); req.pause(); return resolve(null); }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
    req.on('aborted', () => reject(new Error('aborted')));
  });
}

/**
 * Request handler for everything under /api, used by the production server and the Vite dev server.
 * handle() resolves false when the request is not for the API.
 * @param {{ dataDir: string, getScanUrl?: () => string | null, maxCreations?: number, heartbeatMs?: number }} options
 */
export async function createApi({ dataDir, getScanUrl = () => null, getDriveUrl = () => null, driveTimeoutMs = 4000, maxCreations = 500, heartbeatMs = 20_000 }) {
  const store = await new CreationFiles(dataDir, maxCreations).open();
  const clients = new Set();
  const publish = (event) => { for (const res of clients) res.write(`data: ${JSON.stringify(event)}\n\n`); };
  const heartbeat = setInterval(() => { for (const res of clients) res.write(': still here\n\n'); }, heartbeatMs);
  heartbeat.unref();
  /** Vehicle id -> the phone that is steering it. One driver each, until it stops or goes quiet. */
  const drivers = new Map();
  const stopDriving = (id) => {
    const d = drivers.get(id);
    if (!d) return;
    clearTimeout(d.timer);
    drivers.delete(id);
    publish({ type: 'drive', id, input: null });
  };
  const axis = (n) => (Number.isFinite(n) ? Math.max(-1, Math.min(1, Math.round(n * 100) / 100)) : 0);
  const toCreation = ({ id, vehicle, name, createdAt }) => ({ id, vehicle, name, createdAt, textureUrl: `/api/creations/${id}/texture` });

  async function route(req, res, url) {
    const { method } = req;
    const p = url.pathname;

    if (p === '/api/info' && method === 'GET') return json(res, 200, { app: 'coloring-city', scanUrl: getScanUrl(), driveUrl: getDriveUrl() });

    if (p === '/api/events' && method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no', 'X-Content-Type-Options': 'nosniff' });
      res.write('retry: 2000\n\n');
      clients.add(res);
      res.on('close', () => clients.delete(res));
      return;
    }

    if (method !== 'GET' && method !== 'HEAD' && !sameOrigin(req)) return fail(res, 403, 'Requests from other sites are not allowed.');

    if (p === '/api/creations') {
      if (method === 'GET') return json(res, 200, store.list().map(toCreation));
      if (method !== 'POST') return fail(res, 405, 'Method not allowed.', { Allow: 'GET, POST' });
      const reject = (status, msg) => { // the body may still be arriving, so drop the connection after answering
        res.once('finish', () => setTimeout(() => req.destroy(), 200).unref());
        fail(res, status, msg, req.httpVersionMajor < 2 ? { Connection: 'close' } : {});
      };
      const vehicle = url.searchParams.get('vehicle');
      if (!VEHICLES.includes(vehicle)) return reject(400, 'Unknown vehicle.');
      if (store.full) return reject(507, 'The city is full. Delete some vehicles in the gallery first.');
      const body = await readBody(req, MAX_UPLOAD);
      if (!body) return reject(413, 'That picture is too big.');
      const ext = sniffImage(body);
      if (!ext) return fail(res, 415, 'That is not a WebP, PNG or JPEG picture.');
      try {
        const creation = toCreation(await store.add(vehicle, url.searchParams.get('name'), body, ext));
        json(res, 201, creation);
        publish({ type: 'added', creation });
      } catch (e) {
        if (e instanceof StoreFullError) return fail(res, 507, 'The city is full. Delete some vehicles in the gallery first.');
        throw e;
      }
      return;
    }

    const drive = /^\/api\/drive\/([^/]+)$/.exec(p);
    if (drive) {
      if (method !== 'POST') return fail(res, 405, 'Method not allowed.', { Allow: 'POST' });
      const id = drive[1];
      const body = await readBody(req, 1024);
      let msg = null;
      try { msg = JSON.parse(String(body)); } catch { /* answered below */ }
      if (!msg || typeof msg !== 'object' || typeof msg.driver !== 'string' || !/^[0-9a-f]{16,64}$/.test(msg.driver)) return fail(res, 400, 'Bad controls.');
      if (!ID_RE.test(id) || !store.get(id)) { stopDriving(id); return fail(res, 404, 'That vehicle is gone.'); }
      const now = drivers.get(id);
      if (now && now.driver !== msg.driver) return fail(res, 409, 'Somebody else is driving this one.');
      if (msg.stop === true) { stopDriving(id); return json(res, 200, { screens: clients.size }); }
      if (!now && drivers.size >= MAX_DRIVERS) return fail(res, 429, `${MAX_DRIVERS} people are driving already. Wait for a turn.`);
      clearTimeout(now?.timer);
      const timer = setTimeout(() => stopDriving(id), driveTimeoutMs);
      timer.unref();
      drivers.set(id, { driver: msg.driver, timer });
      publish({ type: 'drive', id, input: { x: axis(msg.x), y: axis(msg.y), lift: axis(msg.lift), boost: msg.boost === true }, honk: msg.honk === true });
      return json(res, 200, { screens: clients.size });
    }

    const m = /^\/api\/creations\/([^/]+)(\/texture)?$/.exec(p);
    if (m) {
      const [, id, texture] = m;
      const item = ID_RE.test(id) ? store.get(id) : undefined;
      if (texture && method === 'GET') {
        if (!item) return fail(res, 404, 'Not found.');
        const file = createReadStream(store.imagePath(item));
        file.once('error', () => (res.headersSent ? res.destroy() : fail(res, 404, 'Not found.')));
        file.once('open', () => {
          res.writeHead(200, { 'Content-Type': TYPES[item.ext], 'Cache-Control': 'private, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' });
          file.pipe(res);
        });
        res.on('close', () => file.destroy());
        return;
      }
      if (!texture && method === 'DELETE') {
        if (!item || !(await store.remove(id))) return fail(res, 404, 'Not found.');
        json(res, 200, { id });
        stopDriving(id);
        return publish({ type: 'removed', id });
      }
    }
    fail(res, 404, 'Not found.');
  }

  return {
    store,
    async handle(req, res) {
      let url;
      try { url = new URL(req.url, 'http://localhost'); } catch { fail(res, 400, 'Bad address.'); return true; }
      if (url.pathname !== '/api' && !url.pathname.startsWith('/api/')) return false;
      try {
        await route(req, res, url);
      } catch (e) {
        if (e.message !== 'aborted') console.error('[api]', e);
        if (!res.headersSent && !res.destroyed) fail(res, 500, 'Something went wrong on the server.');
      }
      return true;
    },
    close() {
      clearInterval(heartbeat);
      for (const d of drivers.values()) clearTimeout(d.timer);
      drivers.clear();
      for (const res of clients) res.end();
      clients.clear();
    },
  };
}
