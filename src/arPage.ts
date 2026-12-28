/** The city in your room: ar.html. */
import { ArSession, type PanelButton, type Phase } from './ar/ArSession';
import { sheetPose, type SheetSpot } from './ar/sheetPose';
import { City } from './city/City';
import { encodeTexture } from './scan/ScanUI';
import { ScanWorker } from './scan/ScanWorker';
import type { Pt } from './scan/homography';
import { openStore } from './store/CreationStore';
import { DrivePad } from './ui/DrivePad';
import { $, VEHICLE_LABEL } from './ui/dom';
import { Roster } from './ui/Roster';
import './ui/style.css';
import './ar/ar.css';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const START = $<HTMLButtonElement>('#ar-start');

async function start() {
  const fail = (text: string) => { $('#ar-status').textContent = text; START.hidden = true; };
  if (!window.isSecureContext) return fail('AR needs a secure page. Open this address with https:// instead.');
  if (!(await ArSession.supported())) return fail('This browser cannot do AR. Use Chrome on an Android phone, or the browser in a Meta Quest headset.');

  const city = await City.create($<HTMLCanvasElement>('#city'), { quality: 'low', ambientVehicles: 6 });
  const store = await openStore();
  const roster = new Roster(city);
  const say = (text: string) => { $('#ar-hint').textContent = text; if (!ar.hasScreen) ar.say(text); };

  let selected: string | null = null;
  /** Vehicles that should rise from a real spot, by creation id. */
  const spots = new Map<string, SheetSpot>();
  /** Where phone-scanned sheets rise from (headsets). */
  let sheetSpot: SheetSpot | null = null;
  /** While our own scan is being saved, arrivals wait, so that it is known where to rise from. */
  let sending: Promise<unknown> = Promise.resolve();
  let live = false;

  const ar = new ArSession(city, {
    phase: (p) => show(p),
    spot: (s) => { sheetSpot = s; },
    button: (id) => act(id),
    end: () => location.reload(),
  });
  await ar.prepare();

  // --- vehicles -----------------------------------------------------------
  store.subscribe((e) => void sending.catch(() => {}).then(() => {
    if (e.type === 'removed') return roster.removed(e.id);
    const spot = spots.get(e.creation.id) ?? sheetSpot;
    spots.delete(e.creation.id);
    if (spot && live) city.emergeFrom(e.creation.id, ar.cityOrigin(spot));
    roster.added(e.creation);
    if (live) say(`${e.creation.name || `A new ${VEHICLE_LABEL[e.creation.vehicle].toLowerCase()}`} is on the way!`);
  }));
  await roster.load(await store.list());

  // --- driving ------------------------------------------------------------
  let driving: { id: string; stop(): void } | null = null;
  function drive(id: string) {
    const c = roster.get(id);
    if (!c || !city.drive(id, { x: 0, y: 0, lift: 0, boost: false })) return say('Tap one of your own vehicles first.');
    const pad = ar.hasScreen ? new DrivePad($('#ar-pad'), c.vehicle, () => city.honk(id)) : null;
    if (!pad) say(ar.sticks() ? 'Thumbsticks steer. A is turbo, B honks.' : 'Pick up the controllers to steer.');
    let honked = false;
    const timer = setInterval(() => {
      const stick = ar.sticks();
      city.drive(id, pad?.input ?? stick ?? { x: 0, y: 0, lift: 0, boost: false });
      if (stick?.honk && !honked) city.honk(id);
      honked = !!stick?.honk;
    }, 33);
    driving = { id, stop() { driving = null; clearInterval(timer); pad?.dispose(); city.drive(id, null); show(ar.phase); } };
    show(ar.phase);
  }
  store.onDrive((e) => {
    if (driving?.id === e.id) return;
    if (e.input && !city.has(e.id)) return roster.visit(e.id);
    if (city.drive(e.id, e.input) && e.input && e.honk) city.honk(e.id);
  });
  city.on('drivers', (ids) => { if (driving && !ids.includes(driving.id)) driving.stop(); });
  city.on('select', (id) => { selected = id; if (live) show(ar.phase); });

  // --- scanning with the AR camera ------------------------------------------
  let scan: ScanWorker | null = null;
  function stopScan() { scan?.dispose(); scan = null; }
  // Which way up the camera image comes is up to the device, so after some misses try it the other way.
  let flipped = false, misses = 0;
  async function grab(maxSide: number) {
    const frame = await ar.grab(maxSide);
    if (flipped) flipRows(frame.image);
    return frame;
  }
  async function scanSheet() {
    const worker = (scan = new ScanWorker());
    show(ar.phase);
    say('Point at your colored sheet and fit the whole page in view.');
    let last: Pt[] | null = null, since = 0;
    try {
      while (scan === worker) {
        const frame = await grab(1280);
        const size = { width: frame.image.width, height: frame.image.height };
        const d = await worker.detect(frame.image);
        if (scan !== worker) return;
        if (!d.found || !d.markers) {
          if (++misses >= 8) { misses = 0; flipped = !flipped; }
          last = null; say(d.message); await sleep(150); continue;
        }
        misses = 0;
        const m = d.markers, across = Math.hypot(m[1].x - m[0].x, m[1].y - m[0].y);
        const moved = last ? Math.max(...m.map((p, i) => Math.hypot(p.x - last![i].x, p.y - last![i].y))) / across : 1;
        last = m;
        if (moved > 0.03) { since = performance.now(); say('Hold still…'); await sleep(120); continue; }
        if (performance.now() - since < 500) { await sleep(100); continue; }
        say('Looking at your colors…');
        const result = await worker.scan((await grab(2560)).image);
        if (scan !== worker) return;
        if (!result.ok) { say(result.message); last = null; await sleep(1500); continue; }
        const canvas = document.createElement('canvas');
        canvas.width = result.texture.width; canvas.height = result.texture.height;
        canvas.getContext('2d')!.putImageData(new ImageData(result.texture.data as Uint8ClampedArray<ArrayBuffer>, canvas.width, canvas.height), 0, 0);
        const blob = await encodeTexture(canvas);
        const spot = sheetPose(m, size, frame.proj, frame.view);
        const added = store.add(result.vehicle, '', blob).then((c) => { if (spot) spots.set(c.id, spot); });
        sending = added;
        await added;
        break;
      }
    } catch (e) {
      if (scan !== worker) return;
      console.error(e);
      say('That scan did not work. Please try again.');
    }
    if (scan === worker) { stopScan(); show(ar.phase); }
  }

  // --- buttons ----------------------------------------------------------------
  function act(id: string) {
    if (id === 'scan') { if (scan) { stopScan(); say(''); show(ar.phase); } else void scanSheet(); }
    else if (id === 'spot') { ar.pickSpot(); }
    else if (id === 'drive') { if (driving) driving.stop(); else if (selected) drive(selected); }
    else if (id === 'move') { stopScan(); ar.move(); }
    else if (id === 'smaller') ar.grow(1 / 1.3);
    else if (id === 'bigger') ar.grow(1.3);
    else if (id === 'exit') ar.end();
  }

  function show(phase: Phase) {
    const buttons: PanelButton[] = [];
    if (phase === 'placed') {
      if (ar.canSeeCamera) buttons.push({ id: 'scan', label: scan ? 'Stop scanning' : 'Scan a sheet' });
      else buttons.push({ id: 'spot', label: 'Set sheet spot' });
      if (driving || (selected && roster.get(selected))) buttons.push({ id: 'drive', label: driving ? 'Stop driving' : 'Drive' });
      buttons.push({ id: 'move', label: 'Move city' });
    }
    if (ar.hasScreen) {
      for (const b of document.querySelectorAll<HTMLButtonElement>('#ar-buttons button')) {
        const want = buttons.find((w) => w.id === b.dataset.do);
        b.hidden = !want && !['smaller', 'bigger', 'exit'].includes(b.dataset.do!);
        if (want) b.textContent = want.label;
      }
    } else {
      ar.setPanel(phase === 'placed' ? [...buttons, { id: 'smaller', label: 'Smaller' }, { id: 'bigger', label: 'Bigger' }, { id: 'exit', label: 'Leave AR' }] : []);
    }
    if (phase === 'placing') say(ar.hasScreen ? 'Aim at a table or the floor, then tap to set the city down.' : 'Point at a table or the floor, then pinch or pull the trigger.');
    else if (phase === 'spot') say('Point at the middle of your sheet, then tap.');
    else if (!scan && !driving) {
      const phone = store.scanUrl();
      say(ar.canSeeCamera ? 'Drag to move. Pinch to resize. Tap a vehicle to meet it.' : phone ? `Scan sheets with your phone: ${phone.replace(/^https:\/\//, '')}` : 'Drag to move. Use two hands to resize.');
    }
  }

  $('#ar-buttons').addEventListener('click', (e) => {
    const id = (e.target as Element).closest<HTMLElement>('[data-do]')?.dataset.do;
    if (id) act(id);
  });
  START.addEventListener('click', async () => {
    START.disabled = true;
    try {
      await ar.start($('#ar-overlay'));
    } catch (e) {
      console.error(e);
      START.disabled = false;
      $('#ar-status').textContent = 'AR could not start. Check that the browser may use the camera, then try again.';
      return;
    }
    live = true;
    $('#ar-intro').hidden = true;
    $('#ar-overlay').hidden = false;
    show(ar.phase);
  });
  START.disabled = false;
  $('#ar-status').textContent = 'Set the city on a table or the floor, then bring your drawings into it.';
}

function flipRows({ data, width, height }: { data: Uint8ClampedArray; width: number; height: number }) {
  const line = width * 4, spare = new Uint8ClampedArray(line);
  for (let y = 0; y < height >> 1; y++) {
    const a = y * line, b = (height - 1 - y) * line;
    spare.set(data.subarray(a, a + line)); data.copyWithin(a, b, b + line); data.set(spare, b);
  }
}

start().catch((e) => {
  console.error(e);
  $('#ar-status').textContent = 'Something went wrong. Reload the page to try again.';
});
