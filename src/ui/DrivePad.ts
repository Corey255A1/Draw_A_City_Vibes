import type { DriveInput } from '../city/behaviors/drive';
import type { VehicleId } from '../shared/types';
import { el } from './dom';
import './drive.css';

const ROAD: VehicleId[] = ['car', 'truck', 'bus'];
const KEYS: Record<string, string> = {
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  KeyE: 'rise', PageUp: 'rise', KeyQ: 'sink', PageDown: 'sink', ShiftLeft: 'boost', ShiftRight: 'boost',
};

/** Joystick, buttons and keyboard for one vehicle. Read `input` whenever needed. */
export class DrivePad {
  readonly root: HTMLElement;
  private stick = { x: 0, y: 0 };
  private held = new Set<string>();
  private off: (() => void)[] = [];

  constructor(host: HTMLElement, vehicle: VehicleId, private onHonk: () => void) {
    const road = ROAD.includes(vehicle), plane = vehicle === 'plane';
    const base = el('div', 'stick'), knob = el('div', 'knob');
    base.append(knob);
    base.setAttribute('role', 'img');
    base.setAttribute('aria-label', 'Joystick. On a keyboard use the arrow keys.');
    const buttons = el('div', 'pad-buttons');
    if (!road && !plane) buttons.append(this.hold('Up', 'rise', 'rise'), this.hold('Down', 'sink', 'sink'));
    if (vehicle !== 'balloon') buttons.append(this.hold('Turbo', 'boost', 'turbo'));
    const horn = el('button', 'pad-btn horn', plane ? 'Roll' : road ? 'Honk' : 'Beep');
    horn.type = 'button';
    horn.addEventListener('pointerdown', () => this.honk());
    horn.addEventListener('click', (e) => { if (e.detail === 0) this.honk(); }); // keyboard or screen reader
    buttons.append(horn);
    this.root = el('div', 'pad', base, buttons);
    host.append(this.root);

    let finger: number | null = null;
    const move = (e: PointerEvent) => {
      if (e.pointerId !== finger) return;
      const r = base.getBoundingClientRect(), R = r.width / 2, reach = R * 0.62;
      let x = (e.clientX - r.left - R) / reach, y = -(e.clientY - r.top - R) / reach;
      const d = Math.hypot(x, y);
      if (d > 1) { x /= d; y /= d; }
      this.stick = d < 0.12 ? { x: 0, y: 0 } : { x, y };
      knob.style.transform = `translate(${x * reach}px, ${-y * reach}px)`;
    };
    base.addEventListener('pointerdown', (e) => {
      if (finger !== null) return;
      finger = e.pointerId; base.setPointerCapture(e.pointerId); base.classList.add('live'); move(e);
    });
    base.addEventListener('pointermove', move);
    const drop = (e: PointerEvent) => {
      if (e.pointerId !== finger) return;
      finger = null; this.stick = { x: 0, y: 0 }; knob.style.transform = ''; base.classList.remove('live');
    };
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) base.addEventListener(n, drop);
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());

    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = KEYS[e.code];
      if (k) { if (e.type === 'keydown') this.held.add(k); else this.held.delete(k); if (e.code.startsWith('Arrow') || e.code.startsWith('Page')) e.preventDefault(); }
      else if (e.code === 'KeyH' && e.type === 'keydown' && !e.repeat) this.honk();
    };
    const clear = () => this.held.clear();
    addEventListener('keydown', key); addEventListener('keyup', key); addEventListener('blur', clear);
    this.off.push(() => { removeEventListener('keydown', key); removeEventListener('keyup', key); removeEventListener('blur', clear); });
  }

  private honk() { navigator.vibrate?.(30); this.onHonk(); }
  private hold(label: string, action: string, cls: string) {
    const b = el('button', `pad-btn ${cls}`, label), id = `btn-${action}`;
    b.type = 'button';
    b.addEventListener('pointerdown', (e) => { b.setPointerCapture(e.pointerId); this.held.add(id); b.classList.add('live'); });
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) b.addEventListener(n, () => { this.held.delete(id); b.classList.remove('live'); });
    return b;
  }

  get input(): DriveInput {
    const on = (k: string) => (this.held.has(k) || this.held.has(`btn-${k}`) ? 1 : 0), c = (n: number) => Math.max(-1, Math.min(1, Math.round(n * 100) / 100));
    return { x: c(this.stick.x + on('right') - on('left')), y: c(this.stick.y + on('up') - on('down')), lift: on('rise') - on('sink'), boost: !!on('boost') };
  }
  dispose() { this.off.forEach((f) => f()); this.root.remove(); }
}
