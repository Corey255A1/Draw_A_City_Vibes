import { isVehicleId, type Creation, type VehicleId } from '../shared/types';
import type { CreationStore, StoreEvent } from './CreationStore';

interface Row { id: string; vehicle: VehicleId; name: string; createdAt: number; image: ArrayBuffer; type: string }

const wait = <T>(r: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
});

const STORE = 'creations';
const REVOKE_DELAY = 15_000; // the city may still be loading or waving goodbye to the texture

/** Keeps creations in this browser (IndexedDB) and other tabs in step (BroadcastChannel). */
export class StandaloneStore implements CreationStore {
  readonly mode = 'standalone';
  private subs = new Set<(e: StoreEvent) => void>();
  private urls = new Map<string, string>();
  private channel: BroadcastChannel | null;

  static async open(): Promise<StandaloneStore> {
    let req: IDBOpenDBRequest;
    try {
      req = indexedDB.open('coloring-city', 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' }).createIndex('createdAt', 'createdAt');
      return new StandaloneStore(await wait(req));
    } catch {
      throw new Error('This browser is not letting the app save anything. Private browsing can cause this.');
    }
  }

  private constructor(private db: IDBDatabase) {
    db.onversionchange = () => db.close();
    this.channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('coloring-city');
    if (this.channel) this.channel.onmessage = (m) => void this.fromOtherTab(m.data);
  }

  scanUrl() { return null; }
  driveUrl() { return null; }
  onDrive() { /* no other devices without a server */ }

  async list(): Promise<Creation[]> {
    const rows: Row[] = await wait(this.objects('readonly').index('createdAt').getAll());
    return rows.filter((r) => isVehicleId(r.vehicle)).map((r) => this.toCreation(r));
  }

  async add(vehicle: VehicleId, name: string, image: Blob): Promise<Creation> {
    const row: Row = {
      id: Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join(''),
      vehicle,
      name: Array.from(name.replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim()).slice(0, 40).join(''),
      createdAt: Date.now(),
      image: await image.arrayBuffer(), // some Safari versions lose Blobs stored in IndexedDB
      type: image.type,
    };
    try {
      await this.write((s) => s.add(row));
    } catch (e) {
      if ((e as DOMException)?.name === 'QuotaExceededError') throw new Error('This device is out of space. Delete some vehicles in the gallery first.');
      throw e;
    }
    void navigator.storage?.persist?.().catch(() => {});
    const creation = this.toCreation(row);
    this.emit({ type: 'added', creation });
    this.channel?.postMessage({ type: 'added', id: row.id });
    return creation;
  }

  async remove(id: string): Promise<void> {
    await this.write((s) => s.delete(id));
    this.dropped(id);
    this.channel?.postMessage({ type: 'removed', id });
  }

  subscribe(cb: (e: StoreEvent) => void): () => void {
    this.subs.add(cb);
    return () => this.subs.delete(cb);
  }

  private objects(mode: IDBTransactionMode) { return this.db.transaction(STORE, mode).objectStore(STORE); }

  private write(op: (s: IDBObjectStore) => IDBRequest): Promise<void> {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(STORE, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      op(tx.objectStore(STORE));
    });
  }

  private toCreation(r: Row): Creation {
    let textureUrl = this.urls.get(r.id);
    if (!textureUrl) this.urls.set(r.id, (textureUrl = URL.createObjectURL(new Blob([r.image], { type: r.type }))));
    return { id: r.id, vehicle: r.vehicle, name: r.name, createdAt: r.createdAt, textureUrl };
  }

  private emit(e: StoreEvent) { for (const cb of [...this.subs]) cb(e); }

  private dropped(id: string) {
    this.emit({ type: 'removed', id });
    const url = this.urls.get(id);
    if (!url) return;
    this.urls.delete(id);
    setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY);
  }

  private async fromOtherTab(m: { type: string; id: string }) {
    if (m?.type === 'removed') return this.dropped(m.id);
    if (m?.type !== 'added') return;
    const row: Row | undefined = await wait(this.objects('readonly').get(m.id));
    if (row) this.emit({ type: 'added', creation: this.toCreation(row) });
  }
}
