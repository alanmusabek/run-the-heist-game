export type Role = 'fox' | 'byte' | 'brick';
export const ROLES: Role[] = ['fox', 'byte', 'brick'];

export type Channel = 'A' | 'B' | 'C';
export const CHANNELS: Channel[] = ['A', 'B', 'C'];

export interface Pt {
  x: number;
  y: number;
}

export interface Waypoint extends Pt {
  /** ticks to stand still after reaching this waypoint */
  wait: number;
  /** direction (degrees, 0 = east, 90 = south) to look while waiting */
  look?: number;
}

export interface GuardDef extends Pt {
  id: string;
  facing: number;
  /** ticks per step: 1 = brisk, 2 = strolling */
  speed: number;
  route: Waypoint[];
  range: number;
  fov: number;
}

export interface CameraDef extends Pt {
  id: string;
  channel: Channel;
  from: number;
  to: number;
  /** ticks for a full sweep there and back; 0 = fixed */
  period: number;
  range: number;
  fov: number;
}

export interface LaserDef extends Pt {
  id: string;
  channel: Channel;
  /** ticks on, ticks off (off = 0 means always on), phase offset */
  on: number;
  off: number;
  offset: number;
}

export interface TerminalDef extends Pt {
  id: string;
  channel: Channel;
}

export interface EDoorDef extends Pt {
  id: string;
  channel: Channel;
}

export interface LockDef extends Pt {
  id: string;
}

export interface LootDef extends Pt {
  id: string;
  kind: 'cash' | 'safe';
}

export interface CrewDef extends Pt {
  role: Role;
}

export interface Level {
  id: string;
  name: string;
  briefing: string;
  width: number;
  height: number;
  /** '#' wall, '.' floor, 'E' exit, ' ' void */
  tiles: string[];
  crew: CrewDef[];
  guards: GuardDef[];
  cameras: CameraDef[];
  lasers: LaserDef[];
  terminals: TerminalDef[];
  edoors: EDoorDef[];
  locks: LockDef[];
  loot: LootDef[];
  /** how many ticks a hacked channel stays offline */
  channels: Record<Channel, number>;
  /** target time (ticks) for the speed star */
  par: number;
  maxTicks: number;
  custom?: boolean;
}

export type Action =
  | { id: string; type: 'move'; to: Pt }
  | { id: string; type: 'wait'; ticks: number }
  | { id: string; type: 'until'; tick: number }
  | { id: string; type: 'interact'; target: string };

export type Plan = Record<Role, Action[]>;

export const emptyPlan = (): Plan => ({ fox: [], byte: [], brick: [] });
