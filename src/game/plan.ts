import type { Action, Level, Pt, Role } from './types';
import type { InteractKind, Snapshot } from './sim';
import { CAN, DURATION, ROLE_NAME, TICK_SECONDS, VERB, fmtTime, interactKind, newId, worldOf } from './sim';

export const ICON: Record<InteractKind, string> = {
  pick: '🔓',
  hack: '⌨️',
  crack: '🧰',
  grab: '💰',
  takedown: '👊',
};

export const SKILLS: Record<Role, { title: string; can: string }> = {
  fox: { title: 'The Fingers', can: 'Picks locks · cracks safes' },
  byte: { title: 'The Ghost in the Wires', can: 'Hacks terminals' },
  brick: { title: 'The Quiet Muscle', can: 'Takes guards down from behind' },
};

const WHO_CAN: Record<InteractKind, string> = {
  pick: "Only Fox can pick locks",
  hack: "Only Byte can hack terminals",
  crack: "Only Fox can crack safes",
  grab: '',
  takedown: 'Only Brick can take guards down',
};

export interface Intent {
  ok: boolean;
  label: string;
  action?: Action;
}

/** What clicking tile `p` would add to `role`'s plan, given the frame on screen. */
export function intentAt(level: Level, frame: Snapshot, role: Role, p: Pt): Intent {
  const world = worldOf(level);
  const gi = frame.guards.findIndex((g) => g.x === p.x && g.y === p.y && !g.down);
  if (gi >= 0) {
    const id = level.guards[gi].id;
    if (!CAN.takedown.includes(role)) return { ok: false, label: WHO_CAN.takedown };
    return { ok: true, label: `${ICON.takedown} Take down this guard (sneak up from behind)`, action: { id: newId(), type: 'interact', target: id } };
  }
  const obj = world.objAt.get(p.y * level.width + p.x);
  if (obj && obj.kind !== 'edoor' && obj.kind !== 'camera') {
    const kind = interactKind(world, obj.id)!;
    if (!CAN[kind].includes(role)) return { ok: false, label: WHO_CAN[kind] };
    return {
      ok: true,
      label: `${ICON[kind]} ${VERB[kind]} (${DURATION[kind] * TICK_SECONDS}s of work)`,
      action: { id: newId(), type: 'interact', target: obj.id },
    };
  }
  if (obj?.kind === 'camera') return { ok: false, label: 'A camera. Hack its terminal to blind it' };
  if (world.isWall(p.x, p.y)) return { ok: false, label: 'Solid wall' };
  const exit = world.tile(p.x, p.y) === 'E';
  return {
    ok: true,
    label: exit ? `➜ Head for the EXIT (${p.x}, ${p.y})` : obj?.kind === 'edoor' ? `➜ Move into the door (it must be open)` : `➜ Move to (${p.x}, ${p.y})`,
    action: { id: newId(), type: 'move', to: { ...p } },
  };
}

export function describe(level: Level, a: Action): { icon: string; short: string; long: string; kind: string } {
  switch (a.type) {
    case 'move': {
      const exit = worldOf(level).tile(a.to.x, a.to.y) === 'E';
      return { icon: exit ? '🚪' : '➜', short: exit ? 'EXIT' : `${a.to.x},${a.to.y}`, long: exit ? 'Head for the exit' : `Move to (${a.to.x}, ${a.to.y})`, kind: 'move' };
    }
    case 'wait':
      return { icon: '⏸', short: `${a.ticks * TICK_SECONDS}s`, long: `Wait ${a.ticks * TICK_SECONDS} seconds`, kind: 'wait' };
    case 'until':
      return { icon: '⏱', short: fmtTime(a.tick), long: `Hold until ${fmtTime(a.tick)}`, kind: 'wait' };
    case 'interact': {
      const k = interactKind(worldOf(level), a.target);
      if (!k) return { icon: '✖', short: 'gone', long: 'Target missing', kind: 'bad' };
      return { icon: ICON[k], short: VERB[k].split(' ')[0], long: VERB[k], kind: k };
    }
  }
}

export const roleName = (r: Role) => ROLE_NAME[r];
