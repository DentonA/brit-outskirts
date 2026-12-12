export type Direction = "up" | "down";
export type Metal = "copper" | "iron";
export type Ore = Record<Metal, number>;
export type Gear = "knife" | "machete" | "vest" | "pants" | "boots" | "scarf";

export interface Room {
  x: number;
  y: number;
  distance: number;
  radius: number;
}

export interface Layout {
  rooms: Room[];
  edges: [number, number][];
  sites: {
    up: number;
    down?: number;
    copperVein: number;
    ironVein: number;
    guard: number;
  };
}

export interface Floor {
  depth: number;
  seed: number;
  layout: Layout;
  guard: {
    x: number;
    y: number;
    maxHp: number;
    hp: number;
    equipment: Gear[];
  };
  ore: Ore;
  capacity: Ore;
  anchored: boolean;
  station: boolean;
}

export interface Dungeon {
  version: 1;
  rootSeed: number;
  sequence: number;
  depth: number;
  deepest: number;
  floors: Record<number, Floor>;
  liftTier: number;
}
