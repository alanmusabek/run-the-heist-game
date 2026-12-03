/**
 * Proves every campaign level is solvable by running a reference solution
 * through the exact same simulation the game uses.
 *   npm run verify            -> check all levels
 *   npm run verify -- <id> v  -> also print an ASCII replay of one level
 */
import { CAMPAIGN } from '../src/game/levels';
import { simulate, fmtTime, worldOf, viewers, key } from '../src/game/sim';
import type { Action, Plan, Pt } from '../src/game/types';

let n = 0;
const mv = (x: number, y: number): Action => ({ id: `m${n++}`, type: 'move', to: { x, y } });
const until = (tick: number): Action => ({ id: `u${n++}`, type: 'until', tick });
const act = (target: string): Action => ({ id: `i${n++}`, type: 'interact', target });

export const SOLUTIONS: Record<string, Plan> = {
  'dry-run': { fox: [act('$1'), mv(1, 6)], byte: [], brick: [] },
  'night-shift': {
    fox: [act('l1'), until(23), act('l2'), act('$1'), mv(1, 5)],
    byte: [],
    brick: [],
  },
  'eyes-everywhere': {
    fox: [act('$1'), mv(1, 7)],
    byte: [act('t1'), act('t1'), mv(1, 7)],
    brick: [],
  },
  'red-lines': {
    fox: [mv(4, 2), until(5), mv(6, 2), mv(8, 2), mv(10, 2), until(12), mv(12, 2), act('$1'), mv(12, 2), mv(10, 2), until(28), mv(8, 2), until(31), mv(6, 2), mv(4, 4)],
    byte: [act('t1'), mv(4, 4)],
    brick: [],
  },
  'lights-out': {
    fox: [act('l1'), mv(5, 4), until(25), act('$1'), mv(1, 5)],
    byte: [],
    brick: [mv(6, 4), act('g1'), until(16), act('g2'), mv(1, 5)],
  },
  'grand-rehearsal': {
    fox: [act('l1'), act('$1'), mv(7, 4), mv(18, 7)],
    byte: [act('t1'), mv(2, 3), until(29), mv(18, 7)],
    brick: [until(28), act('g1'), mv(18, 7)],
  },
};

/** The obvious plan with no timing. Each one must FAIL, or the level is too easy. */
const NAIVE: Record<string, Plan> = {
  'night-shift': { fox: [act('l1'), act('l2'), act('$1'), mv(1, 5)], byte: [], brick: [] },
  'eyes-everywhere': { fox: [act('$1'), mv(1, 7)], byte: [act('t1'), mv(1, 7)], brick: [] },
  'red-lines': { fox: [act('$1'), mv(4, 4)], byte: [act('t1'), mv(4, 4)], brick: [] },
  'lights-out': { fox: [act('l1'), act('$1'), mv(1, 5)], byte: [], brick: [act('g1'), act('g2'), mv(1, 5)] },
  'grand-rehearsal': { fox: [act('l1'), act('$1'), mv(18, 7)], byte: [act('t1'), mv(18, 7)], brick: [act('g1'), mv(18, 7)] },
};

function replay(id: string) {
  const level = CAMPAIGN.find((l) => l.id === id)!;
  const res = simulate(level, SOLUTIONS[id]);
  const world = worldOf(level);
  const last = Math.min(res.outcome.tick, res.frames.length - 1);
  for (let t = 0; t <= last; t++) {
    const s = res.frames[t];
    const seen = new Set<number>();
    for (const v of viewers(level, s)) world.visible(s, v.x, v.y, v.facing, v.fov, v.range).forEach((k) => seen.add(k));
    const rows: string[] = [];
    for (let y = 0; y < level.height; y++) {
      let row = '';
      for (let x = 0; x < level.width; x++) {
        const c = s.crew.find((c) => c.x === x && c.y === y && c.status !== 'escaped');
        const g = s.guards.find((g) => g.x === x && g.y === y);
        const z = level.lasers.findIndex((l) => l.x === x && l.y === y);
        const o = world.objAt.get(key(x, y, level.width));
        let ch = level.tiles[y][x];
        if (o) ch = { terminal: 'T', safe: 'S', cash: '$', lock: 'L', edoor: 'D', camera: 'C' }[o.kind];
        if (o?.kind === 'lock' && s.openLocks.includes(o.id)) ch = '_';
        if (o?.kind === 'edoor' && world.edoorOpen(s, o.id)) ch = '_';
        if ((o?.kind === 'cash' || o?.kind === 'safe') && s.taken.includes(o.id)) ch = '.';
        if (z >= 0) ch = s.lasersOn[z] ? 'Z' : 'z';
        if (ch === '.' && seen.has(key(x, y, level.width))) ch = ':';
        if (g) ch = g.down ? 'x' : 'G';
        if (c) ch = c.role[0].toUpperCase();
        row += ch;
      }
      rows.push(row);
    }
    console.log(`t=${t} (${fmtTime(t)})\n${rows.join('\n')}\n`);
  }
}

const [only, verbose] = process.argv.slice(2);
let failed = 0;
for (const level of CAMPAIGN) {
  if (only && level.id !== only) continue;
  const plan = SOLUTIONS[level.id];
  if (!plan) {
    console.log(`?? ${level.id}: no reference solution`);
    failed++;
    continue;
  }
  const res = simulate(level, plan);
  const o = res.outcome;
  const ok = o.kind === 'success';
  if (!ok) failed++;
  const at = (p?: Pt) => (p ? `(${p.x},${p.y})` : '');
  console.log(
    `${ok ? 'OK  ' : 'FAIL'} ${level.name.padEnd(28)} t=${o.tick} par=${level.par} ${o.title}: ${o.reason} ${at(o.at)} ${at(o.by)}`,
  );
  if (!ok || verbose) {
    for (const r of ['fox', 'byte', 'brick'] as const)
      res.spans[r].forEach((s, i) => console.log(`     ${r}[${i}] ${plan[r][i].type} ${s.start}->${s.end}${s.blocked ? ' BLOCKED' : ''}${s.invalid ? ' ' + s.invalid : ''}`));
  }
  if (NAIVE[level.id]) {
    const n = simulate(level, NAIVE[level.id]).outcome;
    if (n.kind === 'success') {
      failed++;
      console.log('     !! naive plan wins: level too easy');
    } else console.log(`     naive plan fails as intended at t=${n.tick}: ${n.title}`);
  }
  if (verbose) replay(level.id);
}
process.exit(failed ? 1 : 0);
