import type { Creation, VehicleId } from '../shared/types';
import { ServerStore } from './ServerStore';
import { StandaloneStore } from './StandaloneStore';

export type StoreEvent = { type: 'added'; creation: Creation } | { type: 'removed'; id: string };

/** Controls relayed from a phone; null input means the driver let go. */
export interface DriveEvent { id: string; input: { x: number; y: number; lift: number; boost: boolean } | null; honk?: boolean }

export interface CreationStore {
  readonly mode: 'server' | 'standalone';
  /** Oldest first. */
  list(): Promise<Creation[]>;
  add(vehicle: VehicleId, name: string, image: Blob): Promise<Creation>;
  remove(id: string): Promise<void>;
  /** Changes from any device, this one included, once each. */
  subscribe(cb: (e: StoreEvent) => void): () => void;
  /** LAN address of scan.html, or null when there is no server. */
  scanUrl(): string | null;
  /** LAN address of drive.html, or null when there is no server. */
  driveUrl(): string | null;
  /** Steering from other devices. Never fires without a server. */
  onDrive(cb: (e: DriveEvent) => void): void;
}

/** Server mode if our own API answers next to this page, otherwise browser storage. */
export async function openStore(base = document.baseURI, timeoutMs = 4000): Promise<CreationStore> {
  try {
    const res = await fetch(new URL('api/info', base), { cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) });
    // A static host may answer anything here with its own HTML page.
    if (res.ok && res.headers.get('content-type')?.includes('application/json')) {
      const info = await res.json();
      if (info?.app === 'coloring-city') return new ServerStore(base, typeof info.scanUrl === 'string' ? info.scanUrl : null, typeof info.driveUrl === 'string' ? info.driveUrl : null);
    }
  } catch { /* no server */ }
  return StandaloneStore.open();
}
