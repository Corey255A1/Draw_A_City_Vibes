import type { VehicleId } from '../shared/types';

/** Everything is synthesized. Silent until the first tap or key, as browsers require. */
export class CityAudio {
  private ctx: AudioContext | null = null; private out!: GainNode;
  private engine!: { osc: OscillatorNode; sub: OscillatorNode; gain: GainNode; prop: GainNode; chop: OscillatorNode; burn: GainNode };
  private bird = 3; private lastHonk = 0;
  muted = false;
  constructor() {
    const go = () => { this.start(); removeEventListener('pointerdown', go); removeEventListener('keydown', go); };
    addEventListener('pointerdown', go); addEventListener('keydown', go);
    this.stop = () => { removeEventListener('pointerdown', go); removeEventListener('keydown', go); void this.ctx?.close(); };
  }
  stop: () => void;
  setMuted(m: boolean) { this.muted = m; if (this.ctx) this.out.gain.setTargetAtTime(m ? 0 : 0.5, this.ctx.currentTime, 0.05); }

  private start() {
    if (this.ctx) return;
    let c: AudioContext;
    try { c = this.ctx = new AudioContext(); } catch { return; }
    this.out = c.createGain(); this.out.gain.value = this.muted ? 0 : 0.5; this.out.connect(c.destination);
    const n = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = n.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const loop = (type: BiquadFilterType, f: number, g: number) => { const s = c.createBufferSource(); s.buffer = n; s.loop = true; const q = c.createBiquadFilter(); q.type = type; q.frequency.value = f; const v = c.createGain(); v.gain.value = g; s.connect(q).connect(v).connect(this.out); s.start(); return v; };
    loop('lowpass', 260, 0.05);
    const osc = c.createOscillator(), sub = c.createOscillator(), gain = c.createGain(), low = c.createBiquadFilter();
    osc.type = 'sawtooth'; sub.type = 'triangle'; low.type = 'lowpass'; low.frequency.value = 420; gain.gain.value = 0; osc.connect(low); sub.connect(low); low.connect(gain).connect(this.out); osc.start(); sub.start();
    const prop = loop('bandpass', 190, 0), chop = c.createOscillator(), depth = c.createGain(); chop.frequency.value = 17; depth.gain.value = 0; chop.connect(depth); chop.start();
    this.engine = { osc, sub, gain, prop, chop, burn: loop('bandpass', 620, 0) };
  }

  honk(id: VehicleId, seed: number, volume: number) {
    const c = this.ctx; if (!c || this.muted || volume < 0.02 || c.currentTime - this.lastHonk < 0.08) return;
    this.lastHonk = c.currentTime;
    const base = { car: 392, truck: 220, bus: 262, plane: 523, heli: 494, balloon: 659 }[id] * (1 + (seed % 5) * 0.03), soft = id === 'balloon' || id === 'plane' || id === 'heli';
    for (const [t, len] of id === 'truck' ? [[0, 0.4]] : [[0, 0.11], [0.16, 0.2]]) for (const m of [1, 1.26]) {
      const o = c.createOscillator(), g = c.createGain(), at = c.currentTime + t;
      o.type = soft ? 'sine' : 'square'; o.frequency.value = base * m; g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(volume * (soft ? 0.2 : 0.06), at + 0.015); g.gain.setTargetAtTime(0, at + len, 0.03);
      o.connect(g).connect(this.out); o.start(at); o.stop(at + len + 0.25);
    }
  }
  pop() {
    const c = this.ctx; if (!c || this.muted) return;
    [523, 659, 784, 1047].forEach((f, k) => { const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + k * 0.07; o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(0.16, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.35); o.connect(g).connect(this.out); o.start(t); o.stop(t + 0.4); });
  }
  /** Sound of the followed vehicle; null when nothing is followed. */
  update(dt: number, f: { id: VehicleId; power: number } | null) {
    const c = this.ctx; if (!c) return;
    const e = this.engine, now = c.currentTime, set = (p: AudioParam, v: number, k = 0.12) => p.setTargetAtTime(v, now, k);
    const road = f && (f.id === 'car' || f.id === 'truck' || f.id === 'bus'), low = f?.id === 'car' ? 62 : 44;
    set(e.gain.gain, road ? 0.035 + 0.05 * f.power : 0); set(e.osc.frequency, low * (1 + (f?.power ?? 0) * 0.9)); set(e.sub.frequency, low * 0.5 * (1 + (f?.power ?? 0) * 0.9));
    const fly = f && (f.id === 'plane' || f.id === 'heli') ? f.power : 0;
    set(e.prop.gain, fly ? fly * (0.22 + 0.16 * Math.sin(now * (f!.id === 'heli' ? 34 : 75))) : 0, 0.012);
    set(e.burn.gain, f?.id === 'balloon' ? f.power * 0.3 : 0, 0.08);
    this.bird -= dt;
    if (this.bird < 0) {
      this.bird = 2.5 + Math.random() * 6;
      const n = 2 + Math.floor(Math.random() * 3), b = 2300 + Math.random() * 1400;
      if (!this.muted) for (let k = 0; k < n; k++) { const o = c.createOscillator(), g = c.createGain(), t = now + k * 0.13; o.frequency.setValueAtTime(b, t); o.frequency.exponentialRampToValueAtTime(b * 1.35, t + 0.07); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.018, t + 0.02); g.gain.linearRampToValueAtTime(0, t + 0.09); o.connect(g).connect(this.out); o.start(t); o.stop(t + 0.1); }
    }
  }
}
