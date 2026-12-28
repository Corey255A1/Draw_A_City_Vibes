import type { DriveInput } from '../city/behaviors/drive';

const GAP_MS = 50, IDLE_MS = 700;
/** randomUUID only exists on HTTPS pages; this page usually is not one. */
const token = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');

/**
 * Sends the controls to the server, always the newest state and one request at a time,
 * so a slow Wi-Fi gets fewer updates instead of a growing delay.
 */
export class RemoteDriver {
  private driver = token(); private url: URL; private stopped = false; private timer = 0;
  private busy = false; private honk = false; private last = ''; private lastAt = 0; private misses = 0;
  /** screens = open city pages; ok = false while the server cannot be reached. */
  onState: (s: { ok: boolean; screens: number }) => void = () => {};
  /** The server refused: somebody else drives, the vehicle is gone, ... */
  onEnd: (message: string) => void = () => {};

  constructor(id: string, private read: () => DriveInput, base = document.baseURI) {
    this.url = new URL(`api/drive/${encodeURIComponent(id)}`, base);
    this.timer = window.setInterval(() => void this.tick(), GAP_MS);
    void this.tick();
  }
  beep() { this.honk = true; void this.tick(); }

  private async tick() {
    if (this.stopped || this.busy) return;
    const input = this.read(), now = JSON.stringify(input), honk = this.honk;
    if (!honk && now === this.last && performance.now() - this.lastAt < IDLE_MS) return;
    this.busy = true;
    try {
      const res = await fetch(this.url, { method: 'POST', body: JSON.stringify({ ...input, honk, driver: this.driver }), headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(3000) });
      const body = await res.json().catch(() => ({}));
      if (this.stopped) return;
      if (!res.ok) { this.end(); this.onEnd(typeof body.error === 'string' ? body.error : 'The city stopped answering.'); return; }
      this.last = now; this.lastAt = performance.now(); this.misses = 0;
      if (honk) this.honk = false;
      this.onState({ ok: true, screens: Number(body.screens) || 0 });
    } catch {
      if (!this.stopped && ++this.misses > 1) this.onState({ ok: false, screens: 0 });
      await new Promise((r) => setTimeout(r, 200));
    } finally { this.busy = false; }
  }
  private end() { this.stopped = true; clearInterval(this.timer); }
  /** Let go. Works while the page is closing, too. */
  stop() {
    if (this.stopped) return;
    this.end();
    void fetch(this.url, { method: 'POST', body: JSON.stringify({ driver: this.driver, stop: true }), headers: { 'Content-Type': 'application/json' }, keepalive: true }).catch(() => {});
  }
}
