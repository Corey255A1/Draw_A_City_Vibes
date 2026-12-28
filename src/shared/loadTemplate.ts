import type { SheetTemplate, VehicleId } from './types';

export interface LoadedTemplate { template: SheetTemplate; /** region id per texture pixel, 0 = background */ regionMap: Uint8Array }

let base: string | null = null;
/** Absolute URL of public/. Workers must set it: they resolve relative URLs against their own script. */
export function setAssetBase(url: string): void { base = url; }
export function assetUrl(path: string): string {
  return new URL(path, base ?? new URL(import.meta.env.BASE_URL, document.baseURI)).href;
}

const cache = new Map<VehicleId, Promise<LoadedTemplate>>();

export function loadTemplate(id: VehicleId): Promise<LoadedTemplate> {
  let p = cache.get(id);
  if (!p) {
    p = load(id);
    p.catch(() => cache.delete(id));
    cache.set(id, p);
  }
  return p;
}

async function get(path: string, type: string): Promise<Response> {
  const r = await fetch(assetUrl(path));
  if (!r.ok || !r.headers.get('content-type')?.includes(type)) throw new Error(`Missing asset ${path}`);
  return r;
}

async function load(id: VehicleId): Promise<LoadedTemplate> {
  const [template, blob] = await Promise.all([
    get(`assets/sheets/${id}.json`, 'json').then((r) => r.json() as Promise<SheetTemplate>),
    get(`assets/sheets/${id}_regions.png`, 'image').then((r) => r.blob()),
  ]);
  // Ids must survive exactly: no color management.
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none' });
  const { width: w, height: h } = bmp;
  let ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  if (typeof OffscreenCanvas !== 'undefined') ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!;
  else {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    ctx = c.getContext('2d', { willReadFrequently: true })!;
  }
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  const px = ctx.getImageData(0, 0, w, h).data;
  const regionMap = new Uint8Array(w * h);
  for (let i = 0; i < regionMap.length; i++) regionMap[i] = px[i * 4];
  return { template, regionMap };
}
