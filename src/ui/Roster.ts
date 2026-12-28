import type { Creation } from '../shared/types';

/** The part of City the roster drives. */
export interface CityLike {
  addCreation(c: Creation, opts?: { arrive?: boolean }): Promise<void>;
  removeCreation(id: string): void;
  has(id: string): boolean;
  follow(id: string | null): void;
  readonly activeIds: string[];
}

export const MAX_ACTIVE = 24;

/** Decides which saved creations are out in the city and which wait in the gallery. */
export class Roster {
  private all = new Map<string, Creation>();
  private queue: string[] = [];
  private pumping = false;
  onChange: () => void = () => {};
  onError: (c: Creation, error: unknown) => void = () => {};

  constructor(private city: CityLike, private max = MAX_ACTIVE, private showMs = 6000) {}

  /** Newest first, for the gallery. */
  get creations(): Creation[] { return [...this.all.values()].sort((a, b) => b.createdAt - a.createdAt); }
  get(id: string) { return this.all.get(id); }
  isOut(id: string) { return this.city.has(id); }
  isWaiting(id: string) { return this.queue.includes(id); }

  /** Creations from earlier: the newest ones quietly join the city. */
  async load(creations: Creation[]) {
    for (const c of creations) this.all.set(c.id, c);
    this.onChange();
    for (const c of creations.slice(-this.max)) {
      if (this.city.activeIds.length >= this.max) break; // new arrivals already filled it
      if (this.all.has(c.id) && !this.city.has(c.id) && !this.queue.includes(c.id)) await this.put(c, false);
    }
  }

  added(c: Creation) {
    if (this.all.has(c.id)) return;
    this.all.set(c.id, c);
    this.enqueue(c.id);
  }

  removed(id: string) {
    if (!this.all.delete(id)) return;
    this.queue = this.queue.filter((q) => q !== id);
    if (this.city.has(id)) this.city.removeCreation(id);
    this.onChange();
  }

  /** Follow it, sending it back out first if it was only in the gallery. */
  visit(id: string) {
    if (!this.all.has(id)) return;
    if (this.city.has(id)) this.city.follow(id);
    else if (!this.queue.includes(id)) this.enqueue(id);
  }

  private enqueue(id: string) {
    this.queue.push(id);
    this.onChange();
    void this.pump();
  }

  /** One arrival at a time, so each gets its moment on screen. */
  private async pump() {
    if (this.pumping) return;
    this.pumping = true;
    while (this.queue.length) {
      const c = this.all.get(this.queue[0]);
      if (c && !this.city.has(c.id)) await this.put(c, true);
      this.queue.shift();
      this.onChange();
      if (this.queue.length) await new Promise((r) => setTimeout(r, this.showMs));
    }
    this.pumping = false;
  }

  private async put(c: Creation, arrive: boolean) {
    while (this.city.activeIds.length >= this.max) {
      const oldest = this.city.activeIds[0];
      this.city.removeCreation(oldest);
      if (this.city.activeIds[0] === oldest) break; // never spin on a city that is slow to let go
    }
    try {
      await this.city.addCreation(c, { arrive });
      if (!this.all.has(c.id)) this.city.removeCreation(c.id); // deleted while loading
    } catch (e) {
      this.onError(c, e);
    }
    this.onChange();
  }
}
