import { makeDemoTexture } from '../shared/demoTexture';
import { loadTemplate } from '../shared/loadTemplate';
import { VEHICLE_IDS, type VehicleId } from '../shared/types';
import { City } from './City';

// ?n=24 adds creations with crayon-ish demo textures; everything is on window.dev for scripts.
const hud = document.getElementById('hud')!, q = new URLSearchParams(location.search);
const city = await City.create(document.getElementById('c') as HTMLCanvasElement, { onProgress: (f) => (hud.textContent = `Loading ${Math.round(f * 100)}%`) });
const urls = new Map<string, string>();
async function textureUrl(v: VehicleId, k: number): Promise<string> {
  const key = v + (k % 3); let u = urls.get(key);
  if (!u) {
    const t = await loadTemplate(v), hue = (k * 67) % 360, colors: Record<string, string> = {};
    if (k % 3) [...new Set(t.template.regions.filter((r) => !r.fixed).map((r) => r.name))].forEach((n, i) => { colors[n] = hsl((hue + i * 83) % 360); });
    const img = new Image(); img.src = `./assets/sheets/${v}_lines.png`; await img.decode();
    const c = makeDemoTexture(t, colors, img);
    u = URL.createObjectURL(await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/webp', 0.9))); urls.set(key, u);
  }
  return u;
}
function hsl(h: number) { const f = (n: number) => { const k = (n + h / 30) % 12; return Math.round(255 * (0.62 - 0.33 * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); }; return `#${f(0)}${f(8)}${f(4)}`; }
let n = 0;
const add = async (v: VehicleId, arrive = false) => { const id = `c${n++}`; await city.addCreation({ id, vehicle: v, name: `${v} ${n}`, createdAt: Date.now(), textureUrl: await textureUrl(v, n) }, { arrive }); return id; };
for (let k = 0; k < Number(q.get('n') ?? 6); k++) await add(VEHICLE_IDS[k % 6]);
let status = ''; city.on('status', (s) => { if (s.id === followed) status = s.text; }); let followed: string | null = null; city.on('select', (id) => { followed = id; status = id ? city.statusOf(id) : ''; });
setInterval(() => { const s = city.stats(); hud.textContent = `${s.fps} fps, ${s.drawCalls} draws, ${city.cameraMode} ${followed ?? ''} ${status}`; }, 300);
const gl = city.engine.getGlInfo();
Object.assign(window, { dev: { city, add, gl, ready: true } });
