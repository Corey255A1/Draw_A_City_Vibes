import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Creation } from '../src/shared/types';
import { IdleTimer } from '../src/ui/IdleTimer';
import { Roster } from '../src/ui/Roster';

const make = (n: number): Creation => ({ id: `c${n}`, vehicle: 'car', name: '', createdAt: n, textureUrl: '' });
class FakeCity {
  activeIds: string[] = [];
  log: string[] = [];
  gate: Promise<void> = Promise.resolve();
  async addCreation(c: Creation, o?: { arrive?: boolean }) {
    this.log.push(`${o?.arrive ? 'arrive' : 'add'} ${c.id}`);
    await this.gate;
    if (c.name === 'broken') throw new Error('no texture');
    this.activeIds.push(c.id);
  }
  removeCreation(id: string) { this.activeIds = this.activeIds.filter((a) => a !== id); }
  has(id: string) { return this.activeIds.includes(id); }
  follow(id: string | null) { this.log.push(`follow ${id}`); }
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

it('loads the newest quietly and keeps to the limit', async () => {
  const city = new FakeCity();
  const r = new Roster(city, 3);
  await r.load([1, 2, 3, 4, 5].map(make));
  expect(city.activeIds).toEqual(['c3', 'c4', 'c5']);
  expect(city.log.every((l) => l.startsWith('add'))).toBe(true);
  expect(r.creations.map((c) => c.id)).toEqual(['c5', 'c4', 'c3', 'c2', 'c1']);
  r.visit('c1');
  await vi.runAllTimersAsync();
  expect(city.activeIds).toEqual(['c4', 'c5', 'c1']);
  r.visit('c1');
  expect(city.log.at(-1)).toBe('follow c1');
});

it('brings arrivals in one at a time', async () => {
  const city = new FakeCity();
  const r = new Roster(city, 24, 1000);
  r.added(make(1)); r.added(make(2)); r.added(make(2));
  await vi.advanceTimersByTimeAsync(10);
  expect(city.log).toEqual(['arrive c1']);
  expect(r.isWaiting('c2')).toBe(true);
  await vi.advanceTimersByTimeAsync(1000);
  expect(city.log).toEqual(['arrive c1', 'arrive c2']);
});

it('handles deletion while loading and failed arrivals', async () => {
  const city = new FakeCity();
  const r = new Roster(city, 24, 10);
  const errors: string[] = [];
  r.onError = (c) => errors.push(c.id);
  let open!: () => void;
  city.gate = new Promise((res) => (open = res));
  r.added(make(1));
  r.removed('c1');
  open();
  await vi.runAllTimersAsync();
  expect(city.activeIds).toEqual([]);
  r.added({ ...make(2), name: 'broken' });
  r.added(make(3));
  await vi.runAllTimersAsync();
  expect(errors).toEqual(['c2']);
  expect(city.activeIds).toEqual(['c3']);
});

it('tours when idle and wakes on touch', () => {
  const calls: string[] = [];
  const t = new IdleTimer(1000, () => calls.push('idle'), () => calls.push('wake'));
  vi.advanceTimersByTime(900); t.touch(); vi.advanceTimersByTime(900);
  expect(calls).toEqual([]);
  vi.advanceTimersByTime(100); t.touch(); t.touch();
  expect(calls).toEqual(['idle', 'wake']);
});
