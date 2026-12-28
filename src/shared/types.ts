export const VEHICLE_IDS = ['car', 'truck', 'bus', 'plane', 'heli', 'balloon'] as const;
export type VehicleId = (typeof VEHICLE_IDS)[number];
export const isVehicleId = (s: unknown): s is VehicleId => VEHICLE_IDS.includes(s as VehicleId);

export type PanelName = 'left' | 'right' | 'front' | 'back' | 'top';

/** One colorable (or fixed) area. `id` is the gray value in <id>_regions.png (0 = background). */
export interface SheetRegion {
  id: number;
  name: string;            // "body", "window", ... ; same name on several panels
  panel: PanelName | 'all'; // 'all' = swatch-only average across panels (undersides); never in the region map
  fixed: boolean;          // tires, pupils, blades: not colorable, always drawn in `color`
  color: string;           // "#rrggbb" default / demo color
  /** Texture pixel rect [x,y,w,h] that cleanup fills with the region's average color (or fixed color). */
  swatch: [number, number, number, number];
}

/** public/assets/sheets/<id>.json */
export interface SheetTemplate {
  id: VehicleId;
  version: number;
  title: string;
  texW: number;            // 2048
  texH: number;            // 1531
  regions: SheetRegion[];
  /** Panel rects in texture pixels. */
  panels: { name: PanelName; label: string; rect: [number, number, number, number] }[];
}

export interface Creation {
  id: string;
  vehicle: VehicleId;
  name: string;            // max 40 chars, may be ''
  createdAt: number;       // ms epoch
  /** URL usable as an <img>/Texture src (server URL or blob: URL). */
  textureUrl: string;
}
