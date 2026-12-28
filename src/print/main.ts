import './print.css';
import { assetUrl, loadTemplate } from '../shared/loadTemplate';
import { VEHICLE_IDS, type SheetTemplate, type VehicleId } from '../shared/types';
import { renderSheet } from './renderSheet';

const DPI = 300;
const list = document.getElementById('sheets')!, status = document.getElementById('status')!;
const pages = document.getElementById('pages')!, allButton = document.getElementById('print-all') as HTMLButtonElement;
interface Entry { template: SheetTemplate; lines: HTMLImageElement }
const entries = new Map<VehicleId, Entry>();

async function load(id: VehicleId): Promise<void> {
  const lines = new Image();
  lines.src = assetUrl(`assets/sheets/${id}_lines.png`);
  const [{ template }] = await Promise.all([loadTemplate(id), lines.decode()]);
  entries.set(id, { template, lines });
}

function card(id: VehicleId): HTMLElement {
  const { template, lines } = entries.get(id)!;
  const el = document.createElement('article');
  const canvas = document.createElement('canvas'), title = document.createElement('h2'), button = document.createElement('button');
  const view = document.createElement('button');
  renderSheet(canvas, template, lines, 4);
  view.className = 'view';
  view.setAttribute('aria-label', `View the ${template.title} sheet`);
  view.onclick = () => show(id);
  view.append(canvas);
  title.textContent = template.title;
  button.textContent = 'Print';
  button.setAttribute('aria-label', `Print the ${template.title} sheet`);
  button.onclick = () => void print([id]);
  el.append(view, title, button);
  return el;
}

async function print(ids: VehicleId[]): Promise<void> {
  status.textContent = 'Getting the pages ready…';
  const urls: string[] = [];
  try {
    pages.replaceChildren();
    for (const id of ids) {
      const { template, lines } = entries.get(id)!, canvas = document.createElement('canvas');
      renderSheet(canvas, template, lines, DPI / 25.4);
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
      if (!blob) throw new Error('out of memory');
      const img = new Image();
      img.alt = template.title;
      img.src = URL.createObjectURL(blob);
      urls.push(img.src);
      await img.decode();
      pages.append(img);
    }
    status.textContent = '';
    window.print();
  } catch (e) {
    console.error(e);
    status.textContent = 'Could not prepare the pages. Try printing one at a time.';
  } finally {
    // Mobile browsers return from print() before the pages are read.
    setTimeout(() => urls.forEach((u) => URL.revokeObjectURL(u)), 120_000);
  }
}

// Full-size viewer. print.html#bus opens straight on the bus.
const viewer = document.getElementById('viewer') as HTMLDialogElement;
const viewCanvas = document.getElementById('view-sheet') as HTMLCanvasElement;
let current: VehicleId | null = null;

function show(id: VehicleId): void {
  const { template, lines } = entries.get(id)!;
  current = id;
  renderSheet(viewCanvas, template, lines, 8);
  viewCanvas.setAttribute('aria-label', `${template.title} coloring sheet`);
  document.getElementById('view-title')!.textContent = template.title;
  document.getElementById('view-count')!.textContent = `${ready.indexOf(id) + 1} of ${ready.length}`;
  history.replaceState(null, '', `#${id}`);
  if (!viewer.open) viewer.showModal();
}
const step = (by: number) => { if (current) show(ready[(ready.indexOf(current) + by + ready.length) % ready.length]); };
document.getElementById('view-prev')!.onclick = () => step(-1);
document.getElementById('view-next')!.onclick = () => step(1);
document.getElementById('view-close')!.onclick = () => viewer.close();
document.getElementById('view-print')!.onclick = () => { if (current) void print([current]); };
viewer.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowLeft') step(-1);
  else if (e.key === 'ArrowRight') step(1);
});
viewer.addEventListener('click', (e) => { if (e.target === viewer) viewer.close(); });
viewer.addEventListener('close', () => {
  // This event comes a little late: another sheet may have been opened, or its link followed, in the meantime.
  if (viewer.open) return;
  if (location.hash === `#${current}`) history.replaceState(null, '', location.pathname + location.search);
  current = null;
});

const results = await Promise.allSettled(VEHICLE_IDS.map(load));
results.forEach((r) => { if (r.status === 'rejected') console.warn(r.reason); });
const ready = VEHICLE_IDS.filter((id) => entries.has(id));
list.append(...ready.map(card));
allButton.disabled = !ready.length;
allButton.onclick = () => void print(ready);
status.textContent = ready.length ? '' : 'No coloring sheets found. Run "npm run assets" first.';
const openHash = () => { const id = ready.find((v) => v === location.hash.slice(1)); if (id) show(id); };
window.addEventListener('hashchange', openHash);
openHash();
document.body.dataset.ready = 'true';
