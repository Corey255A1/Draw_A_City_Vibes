/** Where everything is. Pure data: +X east, +Z north, metres. */
export const NX = 6, NZ = 5;                 // intersections
export const PITCH_X = 48, PITCH_Z = 42;
export const LANE = 1.6;                     // lane centre from road centre
export const ROAD_HALF = 3.5;                // curb
export const WALK_LINE = 6.9;                // pedestrians' line
export const WALK_EDGE = 8;                  // sidewalk outer edge
export const STOP = 8.4;                     // stop line from the intersection centre
export const BAY_LAT = 2.9;                  // parked lateral offset from lane centre
export const BAY_HALF = 4.2;                 // half length of a bay's flat part
export const BAY_TAPER = 4.2;
export const nodeX = (i: number) => (i - (NX - 1) / 2) * PITCH_X;
export const nodeZ = (j: number) => (j - (NZ - 1) / 2) * PITCH_Z;
export const CITY_X = nodeX(NX - 1) + WALK_EDGE;
export const CITY_Z = nodeZ(NZ - 1) + WALK_EDGE;

export type BayKind = 'shop' | 'bus' | 'dock';
export type Side = 'S' | 'N' | 'E' | 'W';
export type BlockType = 'homes' | 'shops' | 'office' | 'warehouse' | 'park' | 'pond' | 'school' | 'hospital' | 'fire' | 'apartments' | 'plaza';
export interface BlockDef {
  type: BlockType;
  bays: Partial<Record<Side, [BayKind, string]>>;
}
const b = (type: BlockType, bays: BlockDef['bays']): BlockDef => ({ type, bays });
/** BLOCKS[bj][bi]; bj 0 is the south row. */
export const BLOCKS: BlockDef[][] = [
  [
    b('homes', { N: ['bus', 'Sunny Street'], S: ['shop', 'the beach houses'] }),
    b('apartments', { S: ['bus', 'Beach Stop'], N: ['shop', 'the apartments'] }),
    b('pond', { N: ['shop', 'the duck pond'], S: ['bus', 'Duck Pond'] }),
    b('shops', { S: ['shop', 'the ice cream shop'], N: ['shop', 'the bakery'], W: ['bus', 'Market Street'] }),
    b('homes', { N: ['bus', 'Garden Lane'], S: ['shop', 'a friend’s house'] }),
  ],
  [
    b('apartments', { S: ['shop', 'the apartments'], E: ['bus', 'Hill Road'] }),
    b('shops', { S: ['shop', 'the toy shop'], N: ['shop', 'the bakery'], E: ['bus', 'Toy Corner'] }),
    b('office', { S: ['bus', 'City Center'], N: ['shop', 'the tall tower'] }),
    b('shops', { S: ['shop', 'the diner'], N: ['shop', 'the ice cream shop'], W: ['bus', 'Diner Stop'] }),
    b('warehouse', { S: ['dock', 'the warehouse'], W: ['dock', 'the loading dock'], N: ['dock', 'the depot'] }),
  ],
  [
    b('homes', { S: ['shop', 'grandma’s house'], N: ['bus', 'Maple Street'] }),
    b('park', { S: ['shop', 'the park'], N: ['bus', 'Park Gate'] }),
    b('plaza', { S: ['shop', 'the clock tower'], N: ['bus', 'Clock Tower'] }),
    b('shops', { S: ['shop', 'the toy shop'], N: ['shop', 'the diner'], E: ['bus', 'Shop Street'] }),
    b('warehouse', { S: ['dock', 'the crate yard'], W: ['dock', 'the warehouse'], N: ['dock', 'the big depot'] }),
  ],
  [
    b('homes', { S: ['shop', 'a friend’s house'], N: ['bus', 'West Gate'] }),
    b('school', { S: ['bus', 'School'], N: ['shop', 'the school'] }),
    b('hospital', { S: ['shop', 'the hospital'], N: ['bus', 'Hospital'] }),
    b('fire', { S: ['shop', 'the fire station'], N: ['bus', 'Airport'] }),
    b('apartments', { S: ['shop', 'the apartments'], N: ['shop', 'the airport shops'] }),
  ],
];

export interface Rect { x0: number; z0: number; x1: number; z1: number }
/** Buildable interior of a block (inside the sidewalks). */
export const blockRect = (bi: number, bj: number): Rect => ({
  x0: nodeX(bi) + WALK_EDGE, x1: nodeX(bi + 1) - WALK_EDGE,
  z0: nodeZ(bj) + WALK_EDGE, z1: nodeZ(bj + 1) - WALK_EDGE,
});

// Airport, north of the city. Planes use it as a one-way loop: runway eastbound, taxiway westbound.
export const AIRPORT = {
  runwayZ: CITY_Z + 62, runwayHalfW: 6, x0: -88, x1: 88,
  taxiZ: CITY_Z + 42, taxiHalfW: 3.4,
  standZ: CITY_Z + 28, stands: 7, standX: (k: number) => -66 + k * 13,
  terminal: { x: -24, z: CITY_Z + 11 }, hangar: { x: 40, z: CITY_Z + 27 }, tower: { x: 62, z: CITY_Z + 12 },
  pads: [{ x: 78, z: CITY_Z + 26 }, { x: 92, z: CITY_Z + 26 }, { x: 78, z: CITY_Z + 12 }, { x: 92, z: CITY_Z + 12 }],
};
/** Balloon meadow, west of the city. */
export const MEADOW = { x: -CITY_X - 40, z: 10, r: 32 };
