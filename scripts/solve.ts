/**
 * Dev helper: fill `until(-1)` holes in a plan template greedily so that each
 * segment after a hole completes before any alarm. Prints the resulting ticks.
 *   npx tsx scripts/solve.ts <level-id>
 */
import { CAMPAIGN } from '../src/game/levels';
import { simulate } from '../src/game/sim';
import type { Action, Plan, Role } from '../src/game/types';

let n = 0;
const mv = (x: number, y: number): Action => ({ id: `m${n++}`, type: 'move', to: { x, y } });
const hole = (): Action => ({ id: `u${n++}`, type: 'until', tick: -1 });
const act = (target: string): Action => ({ id: `i${n++}`, type: 'interact', target });

const TEMPLATES: Record<string, Plan> = {
  'eyes-everywhere': { fox: [hole(), act('$1'), mv(1, 7)], byte: [act('t1'), hole(), act('t1'), mv(1, 7)], brick: [] },
  'night-shift': { fox: [act('l1'), hole(), act('l2'), act('$1'), hole(), mv(1, 5)], byte: [], brick: [] },
  'red-lines': {
    fox: [mv(4, 2), hole(), mv(6, 2), hole(), mv(8, 2), hole(), mv(10, 2), hole(), mv(12, 2), act('$1'), mv(12, 2), hole(), mv(10, 2), hole(), mv(8, 2), hole(), mv(6, 2), hole(), mv(4, 4)],
    byte: [act('t1'), mv(4, 4)],
    brick: [],
  },
  'lights-out': {
    fox: [hole(), act('l1'), mv(5, 4), hole(), act('$1'), mv(1, 5)],
    byte: [],
    brick: [mv(6, 4), hole(), act('g1'), hole(), act('g2'), mv(1, 5)],
  },
  'grand-rehearsal': {
    fox: [act('l1'), act('$1'), mv(7, 4), hole(), mv(18, 7)],
    byte: [act('t1'), mv(2, 3), hole(), mv(18, 7)],
    brick: [hole(), act('g1'), mv(18, 7)],
  },
};

const id = process.argv[2];
const level = CAMPAIGN.find((l) => l.id === id)!;
const plan = TEMPLATES[id];
const holes: [Role, number][] = [];
for (const r of ['fox', 'byte', 'brick'] as Role[]) plan[r].forEach((a, i) => a.type === 'until' && a.tick === -1 && holes.push([r, i]));
// start all holes at 0
for (const [r, i] of holes) (plan[r][i] as { tick: number }).tick = level.maxTicks - 1;

// order holes by role order list given on cli or default; greedy per hole
const order = process.argv[3] ? process.argv[3].split(',').map(Number) : holes.map((_, i) => i);
for (const hi of order) {
  const [r, i] = holes[hi];
  const a = plan[r][i] as { tick: number };
  let found = false;
  for (let v = 0; v < level.maxTicks; v++) {
    a.tick = v;
    const res = simulate(level, plan);
    if (res.outcome.kind === 'success') {
      found = true;
      break;
    }
    const seg = res.spans[r][i + 1];
    if (seg && seg.end !== null && !seg.blocked && res.outcome.tick > seg.end) {
      found = true;
      break;
    }
  }
  console.log(`hole ${hi} ${r}[${i}] -> ${found ? a.tick : 'NONE'}`);
}
const res = simulate(level, plan);
console.log(res.outcome);
for (const [r, i] of holes) console.log(r, i, (plan[r][i] as { tick: number }).tick);
