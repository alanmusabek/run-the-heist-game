import type { Action, Channel, Level, Plan, Pt, Role } from './types';
import { ROLES } from './types';

/** One simulation tick is half a second of heist time. */
export const TICK_SECONDS = 0.5;

export type InteractKind = 'pick' | 'hack' | 'crack' | 'grab' | 'takedown';

export const DURATION: Record<InteractKind, number> = {
  pick: 3,
  hack: 3,
  crack: 5,
  grab: 1,
  takedown: 1,
};

export const CAN: Record<InteractKind, Role[]> = {
  pick: ['fox'],
  hack: ['byte'],
  crack: ['fox'],
  grab: ['fox', 'byte', 'brick'],
  takedown: ['brick'],
};

export const VERB: Record<InteractKind, string> = {
  pick: 'Pick lock',
  hack: 'Hack terminal',
  crack: 'Crack safe',
  grab: 'Grab loot',
  takedown: 'Takedown',
};

export interface CrewState {
  role: Role;
  x: number;
  y: number;
  facing: number;
  status: 'active' | 'idle' | 'escaped';
  ai: number;
  counter: number;
  working: InteractKind | null;
  progress: number;
  blocked: boolean;
  carrying: number;
}

export interface GuardState {
  id: string;
  x: number;
  y: number;
  facing: number;
  down: boolean;
  ri: number;
  waitLeft: number;
  cooldown: number;
}

export interface Snapshot {
  tick: number;
  crew: CrewState[];
  guards: GuardState[];
  camAngles: number[];
  lasersOn: boolean[];
  openLocks: string[];
  taken: string[];
  until: Record<Channel, number>;
}

export interface ActionSpan {
  start: number | null;
  end: number | null;
  blocked: boolean;
  invalid: string | null;
}

export interface SimEvent {
  tick: number;
  role?: Role;
  kind: InteractKind | 'escape' | 'alarm';
  text: string;
}

export interface Outcome {
  kind: 'success' | 'fail';
  tick: number;
  title: string;
  reason: string;
  /** tile that got the crew caught, if any */
  at?: Pt;
  /** viewer that spotted it, if any */
  by?: Pt;
}

export interface ChannelWindow {
  channel: Channel;
  start: number;
  end: number;
}

export interface SimResult {
  frames: Snapshot[];
  spans: Record<Role, ActionSpan[]>;
  events: SimEvent[];
  outcome: Outcome;
  windows: ChannelWindow[];
  planEnd: Record<Role, number>;
  stats: { takedowns: number };
}

export const ROLE_NAME: Record<Role, string> = { fox: 'Fox', byte: 'Byte', brick: 'Brick' };

/* ---------------------------------------------------------------- geometry */

export const key = (x: number, y: number, w: number) => y * w + x;

const DIRS: [number, number, number][] = [
  [1, 0, 0],
  [0, 1, 90],
  [-1, 0, 180],
  [0, -1, 270],
];

export const norm = (a: number) => ((a % 360) + 360) % 360;
export const angleDiff = (a: number, b: number) => {
  const d = Math.abs(norm(a) - norm(b));
  return d > 180 ? 360 - d : d;
};

export const manhattan = (a: Pt, b: Pt) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

export type ObjKind = 'terminal' | 'safe' | 'cash' | 'lock' | 'edoor' | 'camera';

export interface ObjRef {
  kind: ObjKind;
  id: string;
}

/** Static lookups derived from a level. Cached per level object. */
export class World {
  level: Level;
  w: number;
  h: number;
  objAt = new Map<number, ObjRef>();
  byId = new Map<string, ObjRef & Pt>();

  constructor(level: Level) {
    this.level = level;
    this.w = level.width;
    this.h = level.height;
    const add = (kind: ObjKind, o: { id: string } & Pt) => {
      this.objAt.set(key(o.x, o.y, this.w), { kind, id: o.id });
      this.byId.set(o.id, { kind, id: o.id, x: o.x, y: o.y });
    };
    level.terminals.forEach((o) => add('terminal', o));
    level.loot.forEach((o) => add(o.kind === 'safe' ? 'safe' : 'cash', o));
    level.locks.forEach((o) => add('lock', o));
    level.edoors.forEach((o) => add('edoor', o));
    level.cameras.forEach((o) => add('camera', o));
  }

  tile(x: number, y: number): string {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return ' ';
    return this.level.tiles[y]?.[x] ?? ' ';
  }

  isWall(x: number, y: number) {
    const t = this.tile(x, y);
    return t === '#' || t === ' ';
  }

  channelOff(s: Snapshot, ch: Channel) {
    return s.tick < s.until[ch];
  }

  edoorOpen(s: Snapshot, id: string) {
    const d = this.level.edoors.find((e) => e.id === id);
    return !!d && this.channelOff(s, d.channel);
  }

  crewPassable(s: Snapshot, x: number, y: number) {
    if (this.isWall(x, y)) return false;
    const o = this.objAt.get(key(x, y, this.w));
    if (!o) return true;
    switch (o.kind) {
      case 'lock':
        return s.openLocks.includes(o.id);
      case 'edoor':
        return this.edoorOpen(s, o.id);
      case 'cash':
        return s.taken.includes(o.id);
      default:
        return false;
    }
  }

  guardPassable(_s: Snapshot, x: number, y: number) {
    if (this.isWall(x, y)) return false;
    const o = this.objAt.get(key(x, y, this.w));
    return !o || o.kind === 'lock' || o.kind === 'edoor';
  }

  opaque(s: Snapshot, x: number, y: number) {
    if (this.isWall(x, y)) return true;
    const o = this.objAt.get(key(x, y, this.w));
    if (!o) return false;
    if (o.kind === 'lock') return !s.openLocks.includes(o.id);
    if (o.kind === 'edoor') return !this.edoorOpen(s, o.id);
    return false;
  }

  /** Line of sight between tile centres, ignoring the two end tiles. */
  los(s: Snapshot, ax: number, ay: number, bx: number, by: number) {
    const dx = bx - ax;
    const dy = by - ay;
    const n = Math.ceil(Math.hypot(dx, dy) * 5);
    for (let i = 1; i < n; i++) {
      const t = i / n;
      const px = Math.floor(ax + 0.5 + dx * t);
      const py = Math.floor(ay + 0.5 + dy * t);
      if ((px === ax && py === ay) || (px === bx && py === by)) continue;
      if (this.opaque(s, px, py)) return false;
    }
    return true;
  }

  /** Every tile a viewer can currently see. */
  visible(s: Snapshot, vx: number, vy: number, facing: number, fov: number, range: number): Set<number> {
    const out = new Set<number>();
    const r = Math.ceil(range);
    for (let y = vy - r; y <= vy + r; y++) {
      for (let x = vx - r; x <= vx + r; x++) {
        if (x === vx && y === vy) continue;
        if (x < 0 || y < 0 || x >= this.w || y >= this.h) continue;
        if (this.isWall(x, y)) continue;
        const dx = x - vx;
        const dy = y - vy;
        if (Math.hypot(dx, dy) > range + 0.01) continue;
        const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
        if (angleDiff(ang, facing) > fov / 2 + 0.01) continue;
        if (!this.los(s, vx, vy, x, y)) continue;
        out.add(key(x, y, this.w));
      }
    }
    return out;
  }

  /**
   * Next step from `from` towards the nearest goal tile, or null if no route.
   * Prefers to keep walking straight so paths look natural.
   */
  nextStep(
    from: Pt,
    goals: Pt[],
    passable: (x: number, y: number) => boolean,
    facing: number,
  ): { x: number; y: number; dir: number } | 'here' | null {
    if (goals.some((g) => g.x === from.x && g.y === from.y)) return 'here';
    const dist = new Int32Array(this.w * this.h).fill(-1);
    const q: number[] = [];
    for (const g of goals) {
      if (!passable(g.x, g.y)) continue;
      const k = key(g.x, g.y, this.w);
      if (dist[k] === -1) {
        dist[k] = 0;
        q.push(k);
      }
    }
    for (let qi = 0; qi < q.length; qi++) {
      const k = q[qi];
      const x = k % this.w;
      const y = (k - x) / this.w;
      for (const [ddx, ddy] of DIRS) {
        const nx = x + ddx;
        const ny = y + ddy;
        if (nx < 0 || ny < 0 || nx >= this.w || ny >= this.h) continue;
        const nk = key(nx, ny, this.w);
        if (dist[nk] !== -1 || !passable(nx, ny)) continue;
        dist[nk] = dist[k] + 1;
        q.push(nk);
      }
    }
    let best: { x: number; y: number; dir: number } | null = null;
    let bestD = Infinity;
    for (const [ddx, ddy, dir] of DIRS) {
      const nx = from.x + ddx;
      const ny = from.y + ddy;
      if (nx < 0 || ny < 0 || nx >= this.w || ny >= this.h) continue;
      const d = dist[key(nx, ny, this.w)];
      if (d < 0) continue;
      if (d < bestD || (d === bestD && angleDiff(dir, facing) < 1)) {
        bestD = d;
        best = { x: nx, y: ny, dir };
      }
    }
    return best;
  }
}

const worldCache = new WeakMap<Level, World>();
export const worldOf = (level: Level) => {
  let w = worldCache.get(level);
  if (!w) {
    w = new World(level);
    worldCache.set(level, w);
  }
  return w;
};

/* ------------------------------------------------------------ interactions */

export function interactKind(world: World, target: string): InteractKind | null {
  if (world.level.guards.some((g) => g.id === target)) return 'takedown';
  const o = world.byId.get(target);
  if (!o) return null;
  switch (o.kind) {
    case 'lock':
      return 'pick';
    case 'terminal':
      return 'hack';
    case 'safe':
      return 'crack';
    case 'cash':
      return 'grab';
    default:
      return null;
  }
}

export function cameraAngle(c: Level['cameras'][number], t: number) {
  if (!c.period) return c.from;
  const phase = (((t % c.period) + c.period) % c.period) / c.period;
  const tri = phase < 0.5 ? phase * 2 : 2 - phase * 2;
  // ease the sweep so the camera lingers at its ends
  const eased = (1 - Math.cos(tri * Math.PI)) / 2;
  return c.from + (c.to - c.from) * eased;
}

export function laserOn(l: Level['lasers'][number], t: number) {
  if (l.off <= 0) return true;
  const cyc = l.on + l.off;
  return (((t + l.offset) % cyc) + cyc) % cyc < l.on;
}

/* -------------------------------------------------------------- simulation */

function initial(level: Level): Snapshot {
  const s: Snapshot = {
    tick: 0,
    crew: level.crew.map((c) => ({
      role: c.role,
      x: c.x,
      y: c.y,
      facing: 0,
      status: 'active',
      ai: 0,
      counter: 0,
      working: null,
      progress: 0,
      blocked: false,
      carrying: 0,
    })),
    guards: level.guards.map((g) => ({
      id: g.id,
      x: g.x,
      y: g.y,
      facing: g.facing,
      down: false,
      ri: 0,
      waitLeft: 0,
      cooldown: 0,
    })),
    camAngles: level.cameras.map((c) => cameraAngle(c, 0)),
    lasersOn: level.lasers.map((l) => laserOn(l, 0)),
    openLocks: [],
    taken: [],
    until: { A: 0, B: 0, C: 0 },
  };
  return s;
}

function clone(s: Snapshot): Snapshot {
  return {
    tick: s.tick,
    crew: s.crew.map((c) => ({ ...c })),
    guards: s.guards.map((g) => ({ ...g })),
    camAngles: s.camAngles.slice(),
    lasersOn: s.lasersOn.slice(),
    openLocks: s.openLocks.slice(),
    taken: s.taken.slice(),
    until: { ...s.until },
  };
}

const neighbours = (p: Pt): Pt[] => DIRS.map(([dx, dy]) => ({ x: p.x + dx, y: p.y + dy }));

const dirTo = (from: Pt, to: Pt) => norm((Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI);

export interface Viewer {
  kind: 'guard' | 'camera';
  id: string;
  x: number;
  y: number;
  facing: number;
  fov: number;
  range: number;
}

/** All active eyes in a snapshot. */
export function viewers(level: Level, s: Snapshot): Viewer[] {
  const out: Viewer[] = [];
  const world = worldOf(level);
  level.guards.forEach((g, i) => {
    const gs = s.guards[i];
    if (gs.down) return;
    out.push({ kind: 'guard', id: g.id, x: gs.x, y: gs.y, facing: gs.facing, fov: g.fov, range: g.range });
  });
  level.cameras.forEach((c, i) => {
    if (world.channelOff(s, c.channel)) return;
    out.push({ kind: 'camera', id: c.id, x: c.x, y: c.y, facing: s.camAngles[i], fov: c.fov, range: c.range });
  });
  return out;
}

export function simulate(level: Level, plan: Plan): SimResult {
  const world = worldOf(level);
  const W = world.w;
  const frames: Snapshot[] = [];
  const spans = {} as Record<Role, ActionSpan[]>;
  for (const r of ROLES)
    spans[r] = (plan[r] ?? []).map(() => ({ start: null, end: null, blocked: false, invalid: null }));
  const events: SimEvent[] = [];
  const windows: ChannelWindow[] = [];
  let outcome: Outcome | null = null;
  let takedowns = 0;

  let s = initial(level);
  for (const c of s.crew) if (!(plan[c.role] ?? []).length) c.status = 'idle';
  frames.push(s);

  const onExit = (c: CrewState) => world.tile(c.x, c.y) === 'E';
  const lootTotal = level.loot.length;

  for (let t = 0; t < level.maxTicks; t++) {
    const prev = s;
    s = clone(prev);
    s.tick = t + 1;

    /* ---- crew act, in role order, against the state at the start of the tick */
    for (const c of s.crew) {
      if (c.status === 'escaped') continue;
      const actions: Action[] = plan[c.role] ?? [];
      const sp = spans[c.role];
      c.blocked = false;
      c.working = null;
      let guard = 0;
      while (guard++ < 64) {
        if (c.ai >= actions.length) {
          c.status = 'idle';
          break;
        }
        c.status = 'active';
        const a = actions[c.ai];
        const span = sp[c.ai];
        if (span.start === null) span.start = t;
        const finish = (end: number) => {
          span.end = end;
          c.ai++;
          c.counter = 0;
          c.progress = 0;
        };
        const passable = (x: number, y: number) => world.crewPassable(prev, x, y);

        if (a.type === 'wait') {
          if (a.ticks <= 0) {
            finish(t);
            continue;
          }
          c.counter++;
          if (c.counter >= a.ticks) finish(t + 1);
          break;
        }
        if (a.type === 'until') {
          if (t >= a.tick) {
            finish(t);
            continue;
          }
          if (t + 1 >= a.tick) finish(t + 1);
          break;
        }
        if (a.type === 'move') {
          const step = world.nextStep(c, [a.to], passable, c.facing);
          if (step === 'here') {
            finish(t);
            continue;
          }
          if (!step) {
            c.blocked = true;
            span.blocked = true;
            break;
          }
          c.x = step.x;
          c.y = step.y;
          c.facing = step.dir;
          if (c.x === a.to.x && c.y === a.to.y) finish(t + 1);
          break;
        }
        // interact
        const kind = interactKind(world, a.target);
        if (!kind) {
          span.invalid = 'Target no longer exists';
          finish(t);
          continue;
        }
        if (!CAN[kind].includes(c.role)) {
          span.invalid = `${c.role} can't do that`;
          finish(t);
          continue;
        }
        let targetPos: Pt;
        if (kind === 'takedown') {
          const gi = level.guards.findIndex((g) => g.id === a.target);
          const gs = s.guards[gi];
          if (gs.down) {
            span.invalid = 'Guard already down';
            finish(t);
            continue;
          }
          targetPos = { x: gs.x, y: gs.y };
        } else {
          const o = world.byId.get(a.target)!;
          if ((kind === 'pick' && s.openLocks.includes(o.id)) || ((kind === 'grab' || kind === 'crack') && s.taken.includes(o.id))) {
            span.invalid = 'Already done';
            finish(t);
            continue;
          }
          targetPos = o;
        }
        if (manhattan(c, targetPos) !== 1) {
          const step = world.nextStep(c, neighbours(targetPos), passable, c.facing);
          if (step === 'here') {
            // standing on an adjacent tile that is diagonal? cannot happen; treat as adjacent
          } else if (!step) {
            c.blocked = true;
            span.blocked = true;
            break;
          } else {
            c.x = step.x;
            c.y = step.y;
            c.facing = step.dir;
            break;
          }
        }
        // adjacent: work on it
        c.facing = dirTo(c, targetPos);
        c.working = kind;
        c.counter++;
        c.progress = c.counter / DURATION[kind];
        if (c.counter >= DURATION[kind]) {
          const who = ROLE_NAME[c.role];
          if (kind === 'pick') {
            s.openLocks.push(a.target);
            events.push({ tick: t + 1, role: c.role, kind, text: `${who} picked a lock` });
          } else if (kind === 'hack') {
            const term = level.terminals.find((x) => x.id === a.target)!;
            const end = t + 1 + level.channels[term.channel];
            s.until[term.channel] = Math.max(s.until[term.channel], end);
            windows.push({ channel: term.channel, start: t + 1, end });
            events.push({ tick: t + 1, role: c.role, kind, text: `${who} took channel ${term.channel} offline` });
          } else if (kind === 'grab' || kind === 'crack') {
            s.taken.push(a.target);
            c.carrying++;
            events.push({ tick: t + 1, role: c.role, kind, text: kind === 'crack' ? `${who} cracked the safe` : `${who} bagged the loot` });
          } else if (kind === 'takedown') {
            const gi = level.guards.findIndex((g) => g.id === a.target);
            s.guards[gi].down = true;
            takedowns++;
            events.push({ tick: t + 1, role: c.role, kind, text: `${who} took a guard down` });
          }
          c.working = null;
          finish(t + 1);
        }
        break;
      }
      if (c.status === 'idle' && onExit(c)) {
        c.status = 'escaped';
        events.push({ tick: t + 1, role: c.role, kind: 'escape', text: `${ROLE_NAME[c.role]} slipped out` });
      }
    }

    /* ---- guards patrol */
    level.guards.forEach((gd, i) => {
      const g = s.guards[i];
      if (g.down || gd.route.length === 0) return;
      if (g.waitLeft > 0) {
        g.waitLeft--;
        return;
      }
      const wp = gd.route[g.ri % gd.route.length];
      if (g.x === wp.x && g.y === wp.y) {
        if (wp.look !== undefined) g.facing = wp.look;
        g.ri = (g.ri + 1) % gd.route.length;
        if (wp.wait > 0) {
          g.waitLeft = wp.wait - 1;
          return;
        }
      }
      if (g.cooldown > 0) {
        g.cooldown--;
        return;
      }
      const target = gd.route[g.ri % gd.route.length];
      const step = world.nextStep(g, [target], (x, y) => world.guardPassable(s, x, y), g.facing);
      if (step && step !== 'here') {
        g.x = step.x;
        g.y = step.y;
        g.facing = step.dir;
        g.cooldown = Math.max(0, gd.speed - 1);
      }
    });

    /* ---- devices */
    s.camAngles = level.cameras.map((c) => cameraAngle(c, s.tick));
    s.lasersOn = level.lasers.map((l) => !world.channelOff(s, l.channel) && laserOn(l, s.tick));

    frames.push(s);

    /* ---- detection */
    if (!outcome) {
      const inside = s.crew.filter((c) => c.status !== 'escaped');
      for (const v of viewers(level, s)) {
        if (outcome) break;
        const vis = world.visible(s, v.x, v.y, v.facing, v.fov, v.range);
        for (const c of inside) {
          if (vis.has(key(c.x, c.y, W))) {
            outcome = {
              kind: 'fail',
              tick: s.tick,
              title: v.kind === 'camera' ? 'Caught on camera' : 'Spotted!',
              reason: `${ROLE_NAME[c.role]} was seen by a ${v.kind === 'camera' ? 'security camera' : 'guard'}.`,
              at: { x: c.x, y: c.y },
              by: { x: v.x, y: v.y },
            };
            break;
          }
        }
        if (outcome) break;
        level.guards.forEach((_, gi) => {
          const body = s.guards[gi];
          if (outcome || !body.down || body.id === v.id) return;
          if (vis.has(key(body.x, body.y, W))) {
            outcome = {
              kind: 'fail',
              tick: s.tick,
              title: 'Body discovered',
              reason: `A ${v.kind === 'camera' ? 'camera' : 'guard'} spotted the guard Brick knocked out.`,
              at: { x: body.x, y: body.y },
              by: { x: v.x, y: v.y },
            };
          }
        });
      }
      if (!outcome) {
        level.lasers.forEach((l, li) => {
          if (outcome || !s.lasersOn[li]) return;
          const c = inside.find((c) => c.x === l.x && c.y === l.y);
          if (c)
            outcome = {
              kind: 'fail',
              tick: s.tick,
              title: 'Tripped a laser',
              reason: `${ROLE_NAME[c.role]} walked straight into a live laser grid.`,
              at: { x: l.x, y: l.y },
            };
        });
      }
      if (outcome) events.push({ tick: s.tick, kind: 'alarm', text: 'ALARM!' });
    }

    if (!outcome) {
      const allEscaped = s.crew.every((c) => c.status === 'escaped');
      if (allEscaped) {
        outcome =
          s.taken.length >= lootTotal
            ? { kind: 'success', tick: s.tick, title: 'Clean getaway', reason: 'Everyone is out and the loot is in the van.' }
            : {
                kind: 'fail',
                tick: s.tick,
                title: 'Empty-handed',
                reason: `The crew escaped, but left ${lootTotal - s.taken.length} piece${lootTotal - s.taken.length > 1 ? 's' : ''} of loot behind.`,
              };
      } else if (s.crew.every((c) => c.status !== 'active')) {
        const left = s.crew.filter((c) => c.status === 'idle');
        outcome = {
          kind: 'fail',
          tick: s.tick,
          title: 'Plan ran out',
          reason: `${left.map((c) => ROLE_NAME[c.role]).join(' & ')} ${left.length > 1 ? 'are' : 'is'} still inside with nothing left to do. Every plan must end on an EXIT tile.`,
          at: { x: left[0].x, y: left[0].y },
        };
      }
    }
  }

  if (!outcome) {
    const stuck = s.crew.find((c) => c.blocked);
    outcome = {
      kind: 'fail',
      tick: level.maxTicks,
      title: 'Out of time',
      reason: stuck
        ? `${ROLE_NAME[stuck.role]} got stuck waiting for a route that never opened. The shift change arrives.`
        : 'Dawn breaks and the shift change arrives before the crew gets out.',
      at: stuck ? { x: stuck.x, y: stuck.y } : undefined,
    };
  }

  const planEnd = {} as Record<Role, number>;
  for (const r of ROLES) {
    const sp = spans[r];
    let end = 0;
    for (const x of sp) if (x.end !== null) end = Math.max(end, x.end);
    if (sp.length && sp[sp.length - 1].end === null) end = level.maxTicks;
    planEnd[r] = end;
  }

  return { frames, spans, events, outcome, windows, planEnd, stats: { takedowns } };
}

/** Where a crew member stands once their plan so far is done (the planning cursor). */
export function planCursor(res: SimResult, role: Role): Pt | null {
  const t = Math.min(res.planEnd[role], res.frames.length - 1);
  const c = res.frames[t].crew.find((c) => c.role === role);
  return c ? { x: c.x, y: c.y } : null;
}

export const fmtTime = (ticks: number) => {
  const secs = ticks * TICK_SECONDS;
  const m = Math.floor(secs / 60);
  const s = secs - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
};

let uid = 0;
export const newId = (p = 'a') => `${p}${Date.now().toString(36)}${(uid++).toString(36)}`;
