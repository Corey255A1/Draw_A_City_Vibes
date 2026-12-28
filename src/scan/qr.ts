import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';
import type { Pt } from './homography';
import type { RGBA } from './image';

let ready = false;
/** Tests pass the wasm bytes; browsers fetch the copy bundled by Vite (never a CDN). */
export function configureQr(overrides: Record<string, unknown> = { locateFile: () => wasmUrl }): void {
  prepareZXingModule({ overrides: overrides as never });
  ready = true;
}

export interface QrHit { text: string; /** TL, TR, BR, BL of the symbol as printed */ corners: Pt[] }

export async function readQrs(img: RGBA): Promise<QrHit[]> {
  if (!ready) configureQr();
  const res = await readBarcodes(img as unknown as ImageData, {
    formats: ['QRCode'], tryHarder: true, tryRotate: true, tryInvert: false, maxNumberOfSymbols: 4,
  });
  return res.filter((r) => r.isValid).map((r) => ({
    text: r.text,
    corners: [r.position.topLeft, r.position.topRight, r.position.bottomRight, r.position.bottomLeft],
  }));
}
