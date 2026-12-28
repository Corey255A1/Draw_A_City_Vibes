import type { Creation, VehicleId } from '../shared/types';
import type { CreationStore, DriveEvent, StoreEvent } from './CreationStore';

async function check(res: Response): Promise<Response> {
  if (res.ok) return res;
  const message = await res.json().then((b) => b?.error, () => null);
  throw new Error(typeof message === 'string' ? message : 'The city server could not do that. Please try again.');
}

export class ServerStore implements CreationStore {
  readonly mode = 'server';
  private subs = new Set<(e: StoreEvent) => void>();
  private source: EventSource | null = null;
  /** Ids subscribers have been told about; null until first known. */
  private known: Set<string> | null = null;
  /** Events held back while a re-list is running. */
  private held: StoreEvent[] | null = null;
  private syncRun = 0;

  constructor(private base: string, private phoneUrl: string | null, private drivePage: string | null = null) {}

  driveUrl() { return this.drivePage; }
  onDrive(cb: (e: DriveEvent) => void) { this.driveSubs.add(cb); }
  private driveSubs = new Set<(e: DriveEvent) => void>();

  scanUrl() { return this.phoneUrl; }

  async list(): Promise<Creation[]> {
    const items = await this.fetchList();
    this.known ??= new Set();
    for (const c of items) this.known.add(c.id);
    return items;
  }

  async add(vehicle: VehicleId, name: string, image: Blob): Promise<Creation> {
    const url = this.url('api/creations');
    url.searchParams.set('vehicle', vehicle);
    url.searchParams.set('name', name);
    const res = await this.request(url, { method: 'POST', body: image, headers: { 'Content-Type': image.type || 'application/octet-stream' } });
    return this.fix(await res.json());
  }

  async remove(id: string): Promise<void> {
    await this.request(this.url(`api/creations/${encodeURIComponent(id)}`), { method: 'DELETE' });
  }

  subscribe(cb: (e: StoreEvent) => void): () => void {
    this.subs.add(cb);
    if (!this.source) this.connect();
    return () => {
      this.subs.delete(cb);
      if (!this.subs.size) { this.source?.close(); this.source = null; this.syncRun++; this.held = null; }
    };
  }

  private url(path: string) { return new URL(path, this.base); }
  private fix(c: Creation): Creation { return { ...c, textureUrl: this.url(c.textureUrl).href }; }

  private async request(url: URL, init?: RequestInit): Promise<Response> {
    let res: Response;
    try { res = await fetch(url, init); } catch { throw new Error('Cannot reach the city server. Check the Wi-Fi and try again.'); }
    return check(res);
  }

  private async fetchList(): Promise<Creation[]> {
    const res = await this.request(this.url('api/creations'), { cache: 'no-store' });
    return ((await res.json()) as Creation[]).map((c) => this.fix(c));
  }

  private connect() {
    const source = (this.source = new EventSource(this.url('api/events')));
    source.onopen = () => void this.resync();
    source.onmessage = (m) => {
      let data: StoreEvent | ({ type: 'drive' } & DriveEvent);
      try { data = JSON.parse(m.data); } catch { return; }
      if (data.type === 'drive') { for (const cb of this.driveSubs) cb(data); return; }
      let e: StoreEvent = data;
      if (e.type === 'added') e = { type: 'added', creation: this.fix(e.creation) };
      if (this.held) this.held.push(e); else this.apply(e);
    };
    source.onerror = () => {
      // The browser retries dropped connections itself, but gives up after an error response.
      if (source.readyState !== EventSource.CLOSED || this.source !== source) return;
      setTimeout(() => { if (this.source === source) this.connect(); }, 3000);
    };
  }

  /** After every (re)connect, compare with the full list to catch whatever was missed. */
  private async resync() {
    const run = ++this.syncRun;
    this.held ??= [];
    try {
      const items = await this.fetchList();
      if (run !== this.syncRun) return;
      if (!this.known) {
        this.known = new Set(items.map((c) => c.id));
      } else {
        const now = new Set(items.map((c) => c.id));
        for (const id of [...this.known]) if (!now.has(id)) this.apply({ type: 'removed', id });
        for (const creation of items) this.apply({ type: 'added', creation });
      }
    } catch (e) {
      if (run !== this.syncRun) return;
      console.warn('[store] could not refresh the list', e);
      setTimeout(() => { if (run === this.syncRun && this.source) void this.resync(); }, 3000);
    }
    const held = this.held ?? [];
    this.held = null;
    held.forEach((e) => this.apply(e));
  }

  private apply(e: StoreEvent) {
    this.known ??= new Set();
    if (e.type === 'added') {
      if (this.known.has(e.creation.id)) return;
      this.known.add(e.creation.id);
    } else if (!this.known.delete(e.id)) return;
    for (const cb of [...this.subs]) cb(e);
  }
}
