import { randomBytes } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const VEHICLES = ['car', 'truck', 'bus', 'plane', 'heli', 'balloon'];
export const ID_RE = /^[a-z0-9]{8,32}$/;
export const TYPES = { webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg' };

/** File extension by magic bytes, or null if it is not an image we accept. */
export function sniffImage(b) {
  if (b.length < 16) return null;
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  return null;
}

export const cleanName = (s) =>
  Array.from(String(s ?? '').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim()).slice(0, 40).join('').trim();

export class StoreFullError extends Error {}

export class CreationFiles {
  /** @type {Map<string, {id:string, vehicle:string, name:string, createdAt:number, ext:string}>} */
  items = new Map();
  pending = 0;
  last = 0;

  constructor(dataDir, max = 500) {
    this.dir = path.join(dataDir, 'creations');
    this.max = max;
  }

  async open() {
    await mkdir(this.dir, { recursive: true });
    const found = [];
    for (const file of await readdir(this.dir)) {
      if (file.endsWith('.tmp')) { await rm(path.join(this.dir, file), { force: true }); continue; }
      if (!file.endsWith('.json')) continue;
      try {
        const c = JSON.parse(await readFile(path.join(this.dir, file), 'utf8'));
        if (!ID_RE.test(c.id) || file !== `${c.id}.json` || !VEHICLES.includes(c.vehicle) || !Number.isFinite(c.createdAt) || !Object.hasOwn(TYPES, c.ext)) throw new Error('unexpected contents');
        if (!(await stat(this.imagePath(c))).size) throw new Error('empty image');
        found.push({ id: c.id, vehicle: c.vehicle, name: cleanName(c.name), createdAt: c.createdAt, ext: c.ext });
      } catch (e) {
        console.warn(`[store] skipping ${file}: ${e.message}`);
      }
    }
    found.sort((a, b) => a.createdAt - b.createdAt);
    for (const c of found) this.items.set(c.id, c);
    this.last = found.at(-1)?.createdAt ?? 0;
    return this;
  }

  imagePath(c) { return path.join(this.dir, `${c.id}.${c.ext}`); }
  list() { return [...this.items.values()]; }
  get(id) { return this.items.get(id); }
  get full() { return this.items.size + this.pending >= this.max; }

  async add(vehicle, name, image, ext) {
    if (this.full) throw new StoreFullError();
    this.pending++;
    const id = randomBytes(8).toString('hex');
    this.last = Math.max(Date.now(), this.last + 1); // strictly increasing keeps "oldest first" stable
    const c = { id, vehicle, name: cleanName(name), createdAt: this.last, ext };
    try {
      await this.#write(`${id}.${ext}`, image);
      await this.#write(`${id}.json`, JSON.stringify(c)); // last: an entry exists only once its image does
      this.items.set(id, c);
      return c;
    } catch (e) {
      await rm(this.imagePath(c), { force: true }).catch(() => {});
      throw e;
    } finally {
      this.pending--;
    }
  }

  async remove(id) {
    const c = this.items.get(id);
    if (!c) return false;
    await rm(path.join(this.dir, `${id}.json`), { force: true });
    if (!this.items.delete(id)) return false; // another request removed it meanwhile
    await rm(this.imagePath(c), { force: true });
    return true;
  }

  async #write(name, data) {
    const file = path.join(this.dir, name);
    await writeFile(`${file}.tmp`, data);
    await rename(`${file}.tmp`, file);
  }
}
