import { loadTemplate, setAssetBase } from '../shared/loadTemplate';
import { detectSheet, scanImage, type RGBA, type ScanResult } from './index';
import type { Pt } from './homography';

export type WorkerRequest = { id: number; op: 'detect' | 'scan'; image: RGBA; base: string };
export interface LiveDetection { found: boolean; reason?: string; message: string; outline?: Pt[]; markers?: Pt[]; sharpness: number }
export type WorkerReply = { id: number; live?: LiveDetection; scan?: ScanResult; error?: string };

const post = self as unknown as { postMessage(m: WorkerReply, t?: Transferable[]): void };

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const { id, op, image, base } = e.data;
  try {
    setAssetBase(base);
    if (op === 'scan') {
      const scan = await scanImage(image);
      post.postMessage({ id, scan }, scan.ok ? [scan.texture.data.buffer as ArrayBuffer] : []);
      return;
    }
    const d = await detectSheet(image);
    if (d.ok) void loadTemplate(d.vehicle).catch(() => {}); // warm up for the capture
    post.postMessage({
      id, live: d.ok
        ? { found: true, message: '', outline: d.outline, markers: d.markers, sharpness: d.sharpness }
        : { found: false, reason: d.reason, message: d.message, outline: d.outline, sharpness: 0 },
    });
  } catch (err) {
    post.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
};
