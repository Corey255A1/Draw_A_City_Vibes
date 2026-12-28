import './scan.css';
import type { VehicleId } from '../shared/types';
import { Camera, CameraError } from './camera';
import type { RGBA } from './index';
import type { Pt } from './homography';
import type { Preview } from './Preview';
import { ScanWorker } from './ScanWorker';

export interface ScannerOptions {
  host: HTMLElement;
  onSend(result: { vehicle: VehicleId; name: string; blob: Blob }): Promise<void>;
  onClose?(): void;
}

const LIVE_WIDTH = 1280;     // detection size; capture uses the full frame
const MAX_CAPTURE = 3600;    // long side, enough for one photo pixel per texture pixel
const STEADY_MS = 650;
const STEADY_GIVE_UP_SHARP_MS = 3000;
const LABEL: Record<VehicleId, string> = { car: 'car', truck: 'truck', bus: 'bus', plane: 'plane', heli: 'helicopter', balloon: 'balloon' };

const MARKUP = `
  <div class="scan-stage">
    <video playsinline muted aria-label="Camera view"></video>
    <canvas class="scan-overlay" aria-hidden="true"></canvas>
    <div class="scan-empty" hidden><p></p><button type="button" class="scan-main" data-do="photo">Take a photo</button><button type="button" data-do="retry">Try the camera again</button></div>
    <p class="scan-hint" role="status"></p>
    <div class="scan-busy" hidden><span></span></div>
  </div>
  <div class="scan-controls">
    <button type="button" data-do="photo">Use a photo</button>
    <button type="button" class="scan-shutter" data-do="shoot" aria-label="Scan now"></button>
    <button type="button" data-do="switch" hidden>Switch camera</button>
  </div>
  <form class="scan-result" hidden>
    <canvas class="scan-model" aria-label="Your 3D model, drag to turn it"></canvas>
    <div class="scan-form">
      <h2></h2>
      <label>Give it a name <input name="name" maxlength="40" autocomplete="off" enterkeyhint="send" placeholder="Optional"></label>
      <p class="scan-error" role="alert"></p>
      <div class="scan-actions"><button type="button" data-do="retake">Retake</button><button type="submit" class="scan-main">Send to city</button></div>
    </div>
  </form>
  <button type="button" class="scan-close" data-do="close" aria-label="Close scanner">&#10005;</button>
  <input type="file" accept="image/*" capture="environment" hidden>`;

export function openScanner(opts: ScannerOptions): { close(): void } {
  const root = document.createElement('section');
  root.className = 'scan';
  root.setAttribute('aria-label', 'Scan a coloring sheet');
  root.innerHTML = MARKUP; // static markup only; user text always goes through textContent
  const $ = <T extends Element>(s: string) => root.querySelector<T>(s)!;
  const video = $<HTMLVideoElement>('video'), overlay = $<HTMLCanvasElement>('.scan-overlay'), hint = $<HTMLElement>('.scan-hint');
  const empty = $<HTMLElement>('.scan-empty'), busy = $<HTMLElement>('.scan-busy'), form = $<HTMLFormElement>('.scan-result');
  const file = $<HTMLInputElement>('input[type=file]'), error = $<HTMLElement>('.scan-error');
  const controls = $<HTMLElement>('.scan-controls'), nameInput = $<HTMLInputElement>('input[name=name]');
  const closeButton = $<HTMLButtonElement>('.scan-close');
  closeButton.hidden = !opts.onClose;
  opts.host.append(root);

  const worker = new ScanWorker(), camera = new Camera(video);
  const grab = document.createElement('canvas');
  let mode: 'live' | 'working' | 'result' = 'live';
  let closed = false, preview: Preview | null = null, loop = 0;
  let current: { vehicle: VehicleId; canvas: HTMLCanvasElement } | null = null;
  /** After a capture, no automatic one until this time... */
  let holdUntil = 0;
  /** ...and, when set, not until this already-handled sheet has been moved or swapped. */
  let handled: { text: string; at: Pt[] | null; gone: number } | null = null;

  const say = (text: string) => { if (hint.textContent !== text) hint.textContent = text; hint.hidden = !text; };
  const setBusy = (text: string | null) => { busy.hidden = text === null; if (text) busy.firstElementChild!.textContent = text; };

  function pixels(src: CanvasImageSource, w: number, h: number, maxSide: number): RGBA {
    const k = Math.min(1, maxSide / Math.max(w, h));
    grab.width = Math.round(w * k); grab.height = Math.round(h * k);
    const c = grab.getContext('2d', { willReadFrequently: true })!;
    c.imageSmoothingQuality = 'high';
    c.drawImage(src, 0, 0, grab.width, grab.height);
    return c.getImageData(0, 0, grab.width, grab.height);
  }

  function draw(outline: Pt[] | undefined, markers: Pt[] | undefined, w: number, h: number, progress: number): void {
    const box = overlay.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
    overlay.width = box.width * dpr; overlay.height = box.height * dpr;
    const c = overlay.getContext('2d')!;
    if (!outline) return;
    // Same mapping as object-fit: contain.
    const s = Math.min(overlay.width / w, overlay.height / h), ox = (overlay.width - w * s) / 2, oy = (overlay.height - h * s) / 2;
    c.lineWidth = 5 * dpr; c.lineJoin = 'round';
    c.strokeStyle = markers ? '#3ddc68' : '#ffc928';
    c.beginPath();
    for (const p of outline) c.lineTo(ox + p.x * s, oy + p.y * s);
    c.closePath(); c.stroke();
    for (const m of markers ?? []) {
      c.beginPath(); c.arc(ox + m.x * s, oy + m.y * s, 13 * dpr, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.02, progress)); c.stroke();
    }
  }

  async function live(): Promise<void> {
    const me = ++loop;
    let last: Pt[] | null = null, steadySince = 0;
    if (!handled && performance.now() >= holdUntil) say('Lay the sheet flat and fit the whole page in view.');
    while (!closed && me === loop && mode === 'live') {
      const vw = video.videoWidth, vh = video.videoHeight;
      if (!camera.running || !vw || video.readyState < 2) { await sleep(100); continue; }
      const began = performance.now();
      let d;
      try {
        d = await worker.detect(pixels(video, vw, vh, LIVE_WIDTH));
      } catch (e) {
        if (closed || me !== loop) return;
        console.error(e);
        say('The scanner stopped working. Please reload the page.');
        return;
      }
      if (closed || me !== loop || mode !== 'live') return;
      const w = grab.width, h = grab.height, now = performance.now();
      let progress = 0;
      if (d.found && d.markers) {
        const m = d.markers, size = Math.hypot(m[1].x - m[0].x, m[1].y - m[0].y);
        const moved = last ? Math.max(...m.map((p, i) => Math.hypot(p.x - last![i].x, p.y - last![i].y))) / size : 1;
        last = m;
        if (moved > 0.012) steadySince = now;
        const still = now - steadySince, sharp = d.sharpness > 0.45;
        progress = Math.min(1, still / STEADY_MS);
        if (handled) {
          handled.at ??= m;
          const at = handled.at;
          if (handled.gone >= 3 || Math.max(...m.map((p, i) => Math.hypot(p.x - at[i].x, p.y - at[i].y))) > size * 0.2) { handled = null; steadySince = now; }
        }
        if (handled) { progress = 0; say(handled.text); }
        else if (now < holdUntil) progress = 0; // leave the reason for the failed capture on screen
        else if (size < w * 0.4 && size < h * 0.4) { say('Move a bit closer.'); steadySince = now; }
        else if (still < STEADY_MS) say('Hold still…');
        else if (sharp || still > STEADY_GIVE_UP_SHARP_MS) { draw(d.outline, m, w, h, 1); void shoot(); return; }
        else say('Focusing…');
      } else {
        last = null;
        if (handled) handled.gone++;
        if (now >= holdUntil) say(handled && handled.gone < 3 ? handled.text : d.message);
      }
      draw(d.outline, d.markers, w, h, progress);
      await sleep(Math.max(30, 110 - (performance.now() - began)));
    }
  }

  async function shoot(): Promise<void> {
    if (mode !== 'live' || !video.videoWidth) return;
    handled = null;
    await process(pixels(video, video.videoWidth, video.videoHeight, MAX_CAPTURE));
  }

  async function process(image: RGBA): Promise<void> {
    mode = 'working';
    setBusy('Looking at your colors…');
    try {
      const res = await worker.scan(image);
      if (closed) return;
      if (!res.ok) { resume(res.message); return; }
      const canvas = document.createElement('canvas');
      canvas.width = res.texture.width; canvas.height = res.texture.height;
      canvas.getContext('2d')!.putImageData(new ImageData(res.texture.data as Uint8ClampedArray<ArrayBuffer>, canvas.width, canvas.height), 0, 0);
      await show(res.vehicle, canvas);
    } catch (e) {
      if (closed) return;
      console.error(e);
      resume('Something went wrong with that picture. Please try again.');
    } finally {
      if (!closed) setBusy(null);
    }
  }

  function resume(message: string): void {
    mode = 'live';
    if (camera.running) {
      holdUntil = performance.now() + 3000;
      say(message);
      void live();
    } else showEmpty(message, Camera.available);
  }

  async function show(vehicle: VehicleId, canvas: HTMLCanvasElement): Promise<void> {
    const { Preview } = await import('./Preview');
    if (closed) return;
    camera.stop();
    mode = 'result';
    current = { vehicle, canvas };
    error.textContent = '';
    nameInput.value = '';
    $('h2').textContent = `Your ${LABEL[vehicle]} is ready!`;
    form.hidden = false; controls.hidden = true;
    root.dataset.state = 'result';
    try {
      const p = await Preview.create($<HTMLCanvasElement>('.scan-model'), vehicle, canvas);
      if (closed || mode !== 'result') p.dispose(); else preview = p;
    } catch (e) {
      console.error(e);
      error.textContent = 'The 3D preview could not load, but you can still send it.';
    }
  }

  function leaveResult(): void {
    preview?.dispose(); preview = null; current = null;
    // A disposed WebGL context cannot be reused, so give the next preview a new canvas.
    const old = $<HTMLCanvasElement>('.scan-model');
    old.replaceWith(old.cloneNode() as HTMLCanvasElement);
    form.hidden = true; controls.hidden = false;
    delete root.dataset.state;
  }

  async function send(): Promise<void> {
    if (!current) return;
    const buttons = [...form.querySelectorAll('button')], submit = $<HTMLButtonElement>('button[type=submit]');
    buttons.forEach((b) => { b.disabled = true; });
    submit.textContent = 'Sending…'; error.textContent = '';
    try {
      await opts.onSend({ vehicle: current.vehicle, name: nameInput.value.trim().slice(0, 40), blob: await encodeTexture(current.canvas) });
      if (closed) return;
      leaveResult();
      handled = { text: 'Sent! Look for it in the city. Show me another sheet to scan again.', at: null, gone: 0 };
      await startCamera();
      if (!closed && !camera.running) showEmpty('Sent! Look for it in the city.', Camera.available);
    } catch (e) {
      if (closed) return;
      console.error(e);
      error.textContent = 'It could not be sent. Check the Wi-Fi and try again.';
    } finally {
      buttons.forEach((b) => { b.disabled = false; });
      submit.textContent = 'Send to city';
    }
  }

  function showEmpty(message: string, canRetry: boolean): void {
    empty.hidden = false; say('');
    empty.querySelector('p')!.textContent = message;
    empty.querySelector<HTMLButtonElement>('[data-do=retry]')!.hidden = !canRetry;
    controls.hidden = true;
  }

  async function startCamera(next = false): Promise<void> {
    mode = 'live';
    empty.hidden = true; controls.hidden = false;
    say('Starting the camera…');
    try {
      await (next ? camera.next() : camera.start());
      if (closed || !camera.running) return;
      void live();
      const n = await camera.count();
      $<HTMLButtonElement>('[data-do=switch]').hidden = n < 2;
      controls.dataset.single = String(n < 2);
    } catch (e) {
      if (closed) return;
      const p = e instanceof CameraError ? e.problem : 'none';
      showEmpty({
        insecure: 'Take a photo of your colored sheet with all four corner circles showing.',
        denied: 'The camera is blocked. Allow it in your browser settings, or take a photo instead.',
        busy: 'Another app is using the camera. Close it and try again, or take a photo.',
        none: 'I can\'t find a camera. You can use a photo of your sheet instead.',
      }[p], p !== 'insecure');
    }
  }

  file.onchange = async () => {
    const f = file.files?.[0];
    file.value = '';
    if (!f || mode === 'working') return;
    try {
      const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' });
      const img = pixels(bmp, bmp.width, bmp.height, MAX_CAPTURE);
      bmp.close();
      loop++;
      await process(img);
    } catch (e) {
      console.error(e);
      resume('I couldn\'t open that picture. Try a JPEG or PNG photo.');
    }
  };

  root.addEventListener('click', (e) => {
    const what = (e.target as Element).closest<HTMLElement>('[data-do]')?.dataset.do;
    if (what === 'photo') file.click();
    else if (what === 'shoot') void shoot();
    else if (what === 'switch') void startCamera(true);
    else if (what === 'retry') void startCamera();
    else if (what === 'retake') { leaveResult(); holdUntil = performance.now() + 1500; void startCamera(); }
    else if (what === 'close') close();
  });
  form.addEventListener('submit', (e) => { e.preventDefault(); void send(); });
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && opts.onClose) { e.stopPropagation(); close(); } };
  // Phones freeze the camera in the background; start fresh on return.
  const onVisible = () => {
    if (mode !== 'live') return;
    if (document.hidden) { if (camera.running) { loop++; camera.stop(); } }
    else if (!camera.running && empty.hidden) void startCamera();
  };
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('visibilitychange', onVisible);

  function close(): void {
    if (closed) return;
    closed = true; loop++;
    camera.stop(); worker.dispose(); preview?.dispose();
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('visibilitychange', onVisible);
    root.remove();
    opts.onClose?.();
  }

  void startCamera();
  return { close };
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** WebP where the browser can write it (not Safari), JPEG otherwise. */
export async function encodeTexture(canvas: HTMLCanvasElement): Promise<Blob> {
  const to = (type: string, q: number) => new Promise<Blob | null>((r) => canvas.toBlob(r, type, q));
  const webp = await to('image/webp', 0.9);
  if (webp?.type === 'image/webp') return webp;
  const jpeg = await to('image/jpeg', 0.9);
  if (!jpeg) throw new Error('Could not encode the picture');
  return jpeg;
}
