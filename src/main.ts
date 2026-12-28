import QRCode from 'qrcode';
import { City } from './city/City';
import { openScanner } from './scan/ScanUI';
import { openStore } from './store/CreationStore';
import { Gallery } from './ui/gallery';
import { IdleTimer } from './ui/IdleTimer';
import { Roster } from './ui/Roster';
import { $, toast, VEHICLE_LABEL } from './ui/dom';
import { showThumbnail } from './ui/thumbnail';
import './ui/style.css';

type CameraMode = 'orbit' | 'follow' | 'tour';
const MODES: CameraMode[] = ['orbit', 'follow', 'tour'];
const MODE_LABEL: Record<CameraMode, string> = { orbit: 'Look around', follow: 'Follow', tour: 'City tour' };
const TOUR_AFTER_MS = 3 * 60_000;

/** Preferences are nice to have: some browsers block storage. */
const prefs = {
  get: (k: string) => { try { return localStorage.getItem(`cc-${k}`); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(`cc-${k}`, v); } catch { /* fine */ } },
};

function showFailure(title: string, detail: string) {
  $('#loading').classList.add('failed');
  $('#loading').hidden = false;
  $('#loading-title').textContent = title;
  $('#loading-text').textContent = detail;
  $('#loading-retry').hidden = false;
}

function hasWebGL() {
  try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; }
}

async function start() {
  $('#loading-retry').addEventListener('click', () => location.reload());
  if (!hasWebGL()) {
    return showFailure('No 3D here', 'The city needs WebGL 2. Try a recent Chrome, Edge, Firefox or Safari, and check that hardware acceleration is on.');
  }

  let city: City;
  try {
    city = await City.create($<HTMLCanvasElement>('#city'));
  } catch (e) {
    console.error(e);
    return showFailure('The city did not load', 'Some files could not be loaded. Check the connection and try again.');
  }

  const roster = new Roster(city);
  let mode: CameraMode = 'orbit';
  let selected: string | null = null;
  const statuses = new Map<string, string>();

  // --- camera -------------------------------------------------------------
  const cameraButton = $<HTMLButtonElement>('#btn-camera');
  const showMode = (m: CameraMode) => {
    mode = m;
    $('#camera-label').textContent = MODE_LABEL[m];
    cameraButton.setAttribute('aria-label', `Camera: ${MODE_LABEL[m]}. Press to change`);
  };
  const setMode = (m: CameraMode) => {
    if (m === 'follow' && !selected) {
      const first = city.activeIds.at(-1);
      if (!first) return setMode('tour');
      select(first);
      city.follow(first);
    }
    city.setCameraMode(m);
    showMode(m);
  };
  cameraButton.addEventListener('click', () => setMode(MODES[(MODES.indexOf(mode) + 1) % MODES.length]));

  // --- card for the vehicle being followed --------------------------------
  const card = $('#follow');
  const renderCard = () => {
    const c = selected ? roster.get(selected) : undefined;
    card.hidden = !c;
    if (!c) return;
    const img = $<HTMLImageElement>('#follow-img');
    if (img.dataset.for !== c.id) showThumbnail(img, c);
    $('#follow-name').textContent = c.name || VEHICLE_LABEL[c.vehicle];
    $('#follow-kind').textContent = c.name ? VEHICLE_LABEL[c.vehicle] : '';
    $('#follow-status').textContent = statuses.get(c.id) ?? 'Exploring the city';
  };
  const select = (id: string | null) => { selected = id; renderCard(); };
  $('#follow-close').addEventListener('click', () => { city.follow(null); select(null); setMode('orbit'); });

  city.on('select', (id: string | null) => {
    select(id);
    if (id) showMode('follow');
  });
  city.on('camera', (m: CameraMode) => { if (MODES.includes(m)) showMode(m); });
  city.on('status', (s: { id: string; text: string }) => {
    statuses.set(s.id, s.text);
    if (s.id === selected) renderCard();
  });
  showMode('orbit');

  // --- sound, fullscreen --------------------------------------------------
  const muteButton = $<HTMLButtonElement>('#btn-mute');
  let muted = prefs.get('muted') === '1';
  const showMute = () => {
    city.setMuted(muted);
    muteButton.setAttribute('aria-pressed', String(muted));
    $('#mute-label').textContent = muted ? 'Sound off' : 'Sound on';
    $('#mute-icon').setAttribute('href', muted ? '#i-muted' : '#i-sound');
  };
  muteButton.addEventListener('click', () => { muted = !muted; prefs.set('muted', muted ? '1' : '0'); showMute(); });
  showMute();

  const fullButton = $<HTMLButtonElement>('#btn-full');
  fullButton.hidden = !document.fullscreenEnabled;
  fullButton.addEventListener('click', () => {
    (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
  });

  // --- saved creations ----------------------------------------------------
  let store: Awaited<ReturnType<typeof openStore>>;
  try {
    store = await openStore();
  } catch (e) {
    $('#loading').hidden = true;
    $<HTMLButtonElement>('#btn-scan').disabled = true;
    return toast((e as Error).message);
  }
  const gallery = new Gallery(roster, (id) => store.remove(id));
  roster.onChange = () => {
    if (selected && !roster.isOut(selected) && !roster.isWaiting(selected)) select(null);
    renderCard();
    gallery.refresh();
    $('#hint').hidden = roster.creations.length > 0;
  };
  roster.onError = (c, e) => {
    console.error(e);
    toast(`${c.name || VEHICLE_LABEL[c.vehicle]} could not join the city. You can try again from the gallery.`);
  };
  store.subscribe((e) => {
    if (e.type === 'added') roster.added(e.creation);
    else { statuses.delete(e.id); roster.removed(e.id); }
  });
  $('#btn-gallery').addEventListener('click', () => gallery.open());

  // --- scanning on this device --------------------------------------------
  const scanHost = $('#scan-host');
  let scanning = false;
  $('#btn-scan').addEventListener('click', () => {
    if (scanning) return;
    scanning = true;
    const done = () => {
      scanning = false;
      $('#ui').inert = false;
      $('#btn-scan').focus();
      idle.touch();
    };
    $('#ui').inert = true;
    const scanner = openScanner({
      host: scanHost,
      onSend: async (r) => {
        await store.add(r.vehicle, r.name, r.blob);
        scanner.close();
        if (scanning) done();
      },
      onClose: () => { if (scanning) done(); },
    });
  });

  // --- phone QR card ------------------------------------------------------
  const phoneUrl = store.scanUrl();
  if (phoneUrl) {
    const box = $<HTMLDetailsElement>('#phone');
    box.hidden = false;
    box.open = (prefs.get('phone') ?? (innerWidth > 800 ? '1' : '0')) === '1';
    box.addEventListener('toggle', () => prefs.set('phone', box.open ? '1' : '0'));
    $('#phone-url').textContent = phoneUrl.replace(/^https:\/\//, '');
    await QRCode.toCanvas($<HTMLCanvasElement>('#phone-qr'), phoneUrl, { width: 320, margin: 2 });
  }

  // --- unattended screens tour the city -----------------------------------
  let before: CameraMode | null = null;
  const idle = new IdleTimer(TOUR_AFTER_MS, () => {
    if (scanning || gallery.isOpen || mode === 'tour') return;
    before = mode;
    setMode('tour');
  }, () => {
    if (before && mode === 'tour') setMode(before);
    before = null;
  });
  for (const ev of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart']) {
    addEventListener(ev, () => idle.touch(), { passive: true, capture: true });
  }

  $('#loading').hidden = true;
  $('#ui').hidden = false;
  document.body.dataset.ready = store.mode;
  try {
    await roster.load(await store.list());
  } catch (e) {
    console.error(e);
    toast('Saved vehicles could not be loaded. Reload the page to try again.');
  }
}

start().catch((e) => {
  console.error(e);
  showFailure('Something went wrong', 'Reload the page to try again.');
});
