import { loadTemplate, type LoadedTemplate } from '../shared/loadTemplate';
import type { VehicleId } from '../shared/types';
import { cleanTexture } from './cleanup';
import { detectSheet, type ScanFailure } from './detect';
import type { RGBA } from './image';
import { rectify } from './rectify';

export type { RGBA } from './image';
export type ScanResult = { ok: true; vehicle: VehicleId; texture: RGBA } | ScanFailure;

export { cleanTexture, detectSheet, rectify };

export async function scanImage(img: RGBA, load: (id: VehicleId) => Promise<LoadedTemplate> = loadTemplate): Promise<ScanResult> {
  const det = await detectSheet(img);
  if (!det.ok) return det;
  const loaded = await load(det.vehicle);
  if (loaded.template.version !== det.version) {
    return { ok: false, reason: 'old-sheet', message: 'This sheet is from a different version. Please print a new one.' };
  }
  const { texW, texH } = loaded.template;
  return { ok: true, vehicle: det.vehicle, texture: cleanTexture(rectify(img, det.h, texW, texH), loaded) };
}
