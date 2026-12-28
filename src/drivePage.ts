import type { Creation } from './shared/types';
import { openStore, type CreationStore } from './store/CreationStore';
import { RemoteDriver } from './store/RemoteDriver';
import { $, el, VEHICLE_LABEL } from './ui/dom';
import { DrivePad } from './ui/DrivePad';
import { showThumbnail } from './ui/thumbnail';
import './ui/style.css';

const nameOf = (c: Creation) => c.name || VEHICLE_LABEL[c.vehicle];
const HELP: Record<Creation['vehicle'], string> = {
  car: 'Push the stick to drive.', truck: 'Push the stick to drive.', bus: 'Push the stick to drive.',
  plane: 'Push the stick up to take off and climb, down to land.', heli: 'Hold Up to fly. The stick moves and turns.', balloon: 'Hold Up to float. The stick moves and turns.',
};
let current: { stop(): void } | null = null;
/** Keep the screen on where the browser allows it. */
let awake: { release(): Promise<void> } | null = null;

async function pick(store: CreationStore, note = 'Watch the big screen while you drive.') {
  current?.stop(); current = null;
  $('#drive').hidden = true;
  $('#pick').hidden = false;
  $('#pick-note').textContent = note;
  let all: Creation[];
  try { all = (await store.list()).reverse(); } catch (e) { $('#pick-note').textContent = (e as Error).message; return; }
  if (!all.length) $('#pick-note').textContent = 'Nothing to drive yet. Scan a colored sheet first.';
  $('#cars').replaceChildren(...all.map((c) => {
    const img = el('img'), b = el('button', 'car', el('div', 'picture', img), nameOf(c));
    img.alt = ''; b.type = 'button';
    b.addEventListener('click', () => drive(store, c));
    showThumbnail(img, c);
    return el('li', '', b);
  }));
}

function drive(store: CreationStore, c: Creation) {
  current?.stop();
  $('#pick').hidden = true;
  $('#drive').hidden = false;
  $('#drive-name').textContent = nameOf(c);
  showThumbnail($<HTMLImageElement>('#drive-img'), c);
  const note = $('#drive-note');
  note.textContent = HELP[c.vehicle];
  history.replaceState(null, '', `#${c.id}`);
  const pad = new DrivePad($('#pad-host'), c.vehicle, () => remote.beep());
  const remote = new RemoteDriver(c.id, () => pad.input);
  const say = (text: string) => { if (note.textContent !== text) note.textContent = text; };
  remote.onState = (s) => say(!s.ok ? 'Lost the city. Check the Wi-Fi.' : s.screens ? HELP[c.vehicle] : 'Open the city on the big screen to see it drive.');
  const wake = navigator as { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } };
  wake.wakeLock?.request('screen').then((l) => { awake = l; }, () => {});
  current = { stop() { remote.stop(); pad.dispose(); void awake?.release().catch(() => {}); awake = null; history.replaceState(null, '', location.pathname); } };
  remote.onEnd = (message) => void pick(store, message);
}

const store = await openStore();
if (store.mode !== 'server') {
  $('#pick').hidden = false;
  $('#pick-note').textContent = 'Driving from a phone needs the city server. Without it, press Drive on a vehicle in the city itself.';
} else {
  $('#drive-stop').addEventListener('click', () => void pick(store));
  addEventListener('pagehide', () => { current?.stop(); });
  addEventListener('pageshow', (e) => { if (e.persisted) void pick(store); });
  const id = location.hash.slice(1), first = id ? (await store.list().catch(() => [])).find((c) => c.id === id) : undefined;
  if (first) drive(store, first); else await pick(store);
}
document.body.dataset.ready = store.mode;
