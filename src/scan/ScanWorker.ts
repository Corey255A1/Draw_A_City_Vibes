import { assetUrl } from '../shared/loadTemplate';
import type { RGBA, ScanResult } from './index';
import type { LiveDetection, WorkerReply, WorkerRequest } from './worker';

/** Promise wrapper around the detection worker, so video stays smooth while pages are analysed. */
export class ScanWorker {
  private worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  private pending = new Map<number, { resolve(r: WorkerReply): void; reject(e: Error): void }>();
  private next = 1;

  constructor() {
    this.worker.onmessage = (e: MessageEvent<WorkerReply>) => {
      const p = this.pending.get(e.data.id);
      this.pending.delete(e.data.id);
      if (e.data.error) p?.reject(new Error(e.data.error));
      else p?.resolve(e.data);
    };
    this.worker.onerror = (e) => this.fail(new Error(e.message || 'The scanner could not start'));
  }

  private fail(err: Error): void {
    for (const p of this.pending.values()) p.reject(err);
    this.pending.clear();
  }

  private call(op: 'detect' | 'scan', image: RGBA): Promise<WorkerReply> {
    return new Promise((resolve, reject) => {
      const id = this.next++;
      this.pending.set(id, { resolve, reject });
      const msg: WorkerRequest = { id, op, image: { data: image.data, width: image.width, height: image.height }, base: assetUrl('./') };
      this.worker.postMessage(msg, [image.data.buffer as ArrayBuffer]);
    });
  }

  detect = async (image: RGBA): Promise<LiveDetection> => (await this.call('detect', image)).live!;
  scan = async (image: RGBA): Promise<ScanResult> => (await this.call('scan', image)).scan!;

  dispose(): void {
    this.worker.terminate();
    this.fail(new Error('closed'));
  }
}
