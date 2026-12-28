import type { LoadedTemplate } from './loadTemplate';
import { finishTexture, hexToRgb } from './textureOps';

/** Fills every region with a palette color (by region name) or the template's default. */
export function colorizeRegions({ template, regionMap }: LoadedTemplate, palette: Record<string, string> = {}): { data: Uint8ClampedArray<ArrayBuffer>; width: number; height: number } {
  const { texW: width, texH: height } = template;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  const lut: ([number, number, number] | undefined)[] = [];
  for (const r of template.regions) if (r.panel !== 'all') lut[r.id] = hexToRgb(r.fixed ? r.color : palette[r.name] ?? r.color);
  for (let i = 0; i < regionMap.length; i++) {
    const c = lut[regionMap[i]];
    if (c) { data[i * 4] = c[0]; data[i * 4 + 1] = c[1]; data[i * 4 + 2] = c[2]; }
  }
  return { data, width, height };
}

/** A model texture without a scan: ambient traffic, previews and tests. Lines are drawn on top when given. */
export function makeDemoTexture(loaded: LoadedTemplate, palette?: Record<string, string>, lines?: CanvasImageSource): HTMLCanvasElement {
  const img = colorizeRegions(loaded, palette);
  finishTexture(img, loaded);
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const ctx = c.getContext('2d')!;
  ctx.putImageData(new ImageData(img.data, img.width, img.height), 0, 0);
  if (lines) {
    // Lines must not darken the swatches in the header, so only the artwork area is multiplied.
    ctx.beginPath(); ctx.rect(0, 200, c.width, c.height - 200); ctx.clip();
    ctx.globalCompositeOperation = 'multiply';
    ctx.drawImage(lines, 0, 0, c.width, c.height);
  }
  return c;
}
