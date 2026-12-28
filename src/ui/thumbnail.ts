import { loadTemplate } from '../shared/loadTemplate';
import type { Creation } from '../shared/types';

const cache = new Map<string, Promise<string>>();
let line: Promise<unknown> = Promise.resolve(); // full-size textures are big: decode one at a time

/** Picture of the vehicle's left side, cut out of its coloring sheet. Resolves to a data URL. */
export function thumbnail(c: Creation): Promise<string> {
  let p = cache.get(c.id);
  if (!p) {
    p = line.then(() => render(c));
    line = p.catch(() => {});
    cache.set(c.id, p);
    p.catch(() => cache.delete(c.id));
  }
  return p;
}

export const forgetThumbnail = (id: string) => cache.delete(id);

async function render(c: Creation): Promise<string> {
  const { template, regionMap } = await loadTemplate(c.vehicle);
  const panel = template.panels.find((p) => p.name === 'left');
  if (!panel) throw new Error('sheet has no left panel');
  const [x, y, w, h] = panel.rect.map(Math.round);

  const img = new Image();
  img.src = c.textureUrl;
  await img.decode();
  const cut = document.createElement('canvas');
  cut.width = w;
  cut.height = h;
  const ctx = cut.getContext('2d', { willReadFrequently: true })!;
  const sx = img.naturalWidth / template.texW;
  const sy = img.naturalHeight / template.texH;
  ctx.drawImage(img, x * sx, y * sy, w * sx, h * sy, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      if (!regionMap[(y + j) * template.texW + x + i]) px.data[(j * w + i) * 4 + 3] = 0;
    }
  }
  ctx.putImageData(px, 0, 0);

  const out = document.createElement('canvas');
  const scale = Math.min(320 / w, 240 / h);
  out.width = Math.max(1, Math.round(w * scale));
  out.height = Math.max(1, Math.round(h * scale));
  const o = out.getContext('2d')!;
  o.imageSmoothingQuality = 'high';
  o.drawImage(cut, 0, 0, out.width, out.height);
  return out.toDataURL('image/png');
}

/** Fills `img` when the picture is ready; leaves the placeholder if it fails. */
export function showThumbnail(img: HTMLImageElement, c: Creation) {
  img.removeAttribute('src');
  img.dataset.for = c.id;
  thumbnail(c).then(
    (url) => { if (img.dataset.for === c.id) img.src = url; },
    (e) => console.warn('[thumbnail]', e),
  );
}
