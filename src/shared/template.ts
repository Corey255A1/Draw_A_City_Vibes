import { isVehicleId, type VehicleId } from './types';

/** US Letter landscape. All sheet geometry is in mm, origin top-left. */
export const PAGE = { w: 279.4, h: 215.9 };
/** Bullseye centers; the texture is exactly the rectangle between them. */
export const TEX_RECT = { x: 14, y: 14, w: 251.4, h: 187.9 };
export const TEX_W = 2048;
export const TEX_H = 1531;
export const PX_PER_MM = TEX_W / TEX_RECT.w;

/** Corner bullseye: black disc, white ring, black dot (radii in mm). */
export const MARKER = { outer: 5, ring: 3.2, dot: 1.6 };
export const MARKERS = [
  { name: 'top left', x: 14, y: 14 },
  { name: 'top right', x: 265.4, y: 14 },
  { name: 'bottom right', x: 265.4, y: 201.9 },
  { name: 'bottom left', x: 14, y: 201.9 },
] as const;

/** QR symbol (21x21 modules, version 1, level Q) without its quiet zone. */
export const QR = { x: 125.7, y: 8, size: 28 };
/** Vehicle drawings stay inside this box. */
export const ART_BOX = { x: 22, y: 42, w: 235.4, h: 160 };

export const qrPayload = (v: VehicleId, version: number) => `CC1:${v.toUpperCase()}:${version}`;

export function parseQrPayload(text: string): { vehicle: VehicleId; version: number } | null {
  const m = /^CC1:([A-Z]+):(\d{1,4})$/.exec(text.trim());
  if (!m) return null;
  const vehicle = m[1].toLowerCase();
  return isVehicleId(vehicle) ? { vehicle, version: Number(m[2]) } : null;
}
