import http from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
// @ts-ignore plain JS module
import { createApi } from '../server/api.mjs';
import { openStore, type StoreEvent } from '../src/store/CreationStore';

/** Just enough EventSource for Node: reconnects by itself when dropped, as browsers do. */
class NodeEventSource {
  static CLOSED = 2;
  readyState = 0;
  onopen: any; onmessage: any; onerror: any;
  private ctl = new AbortController();
  constructor(private url: URL) { void this.run(); }
  private async run() {
    while (this.readyState !== 2) {
      try {
        const res = await fetch(this.url, { signal: this.ctl.signal });
        this.onopen?.();
        const r = res.body!.pipeThrough(new TextDecoderStream()).getReader();
        for (let buf = ''; ;) {
          const { value, done } = await r.read();
          if (done) break;
          buf += value;
          const parts = buf.split('\n\n');
          buf = parts.pop()!;
          for (const p of parts) if (p.startsWith('data: ')) this.onmessage?.({ data: p.slice(6) });
        }
      } catch { /* retry */ }
      if (this.readyState !== 2) this.onerror?.();
      await new Promise((r) => setTimeout(r, 30));
    }
  }
  close() { this.readyState = 2; this.ctl.abort(); }
}

const PNG = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, ...new Array(32).fill(0)])], { type: 'image/png' });
let dir: string, api: any, server: http.Server, port = 0;
const up = async () => {
  api = await createApi({ dataDir: dir, getScanUrl: () => 'https://lan/scan.html' });
  server = http.createServer((q, s) => void api.handle(q, s));
  await new Promise<void>((r) => server.listen(port, '127.0.0.1', r));
  port = (server.address() as any).port;
};
const down = async () => { api.close(); server.closeAllConnections(); await new Promise((r) => server.close(r)); };

beforeEach(async () => { port = 0; vi.stubGlobal('EventSource', NodeEventSource); dir = await mkdtemp(path.join(os.tmpdir(), 'cc-store-')); await up(); });
afterEach(async () => { await down(); await rm(dir, { recursive: true }); vi.unstubAllGlobals(); });

it('reports each change once, including changes missed while disconnected', async () => {
  const base = `http://127.0.0.1:${port}/`;
  const store = await openStore(base);
  expect(store.mode).toBe('server');
  expect(store.scanUrl()).toBe('https://lan/scan.html');
  await store.list();
  const events: StoreEvent[] = [];
  const stop = store.subscribe((e) => events.push(e));
  const a = await store.add('car', 'A', PNG);
  expect(a.textureUrl).toBe(`${base}api/creations/${a.id}/texture`);
  await vi.waitFor(() => expect(events).toEqual([{ type: 'added', creation: a }]));

  await down();
  await up();
  const missed = await api.store.add('bus', 'B', Buffer.from(await PNG.arrayBuffer()), 'png'); // no event sent for this one
  await vi.waitFor(() => expect(events).toHaveLength(2), 3000);
  expect(events[1]).toMatchObject({ type: 'added', creation: { id: missed.id } });

  await store.remove(a.id);
  await vi.waitFor(() => expect(events[2]).toEqual({ type: 'removed', id: a.id }));
  await expect(store.remove(a.id)).rejects.toThrow('Not found');
  await new Promise((r) => setTimeout(r, 100));
  expect(events).toHaveLength(3);
  stop();
});
