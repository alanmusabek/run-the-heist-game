import type { CameraDef, Channel, GuardDef, LaserDef, Level, Role } from './types';

/**
 * ASCII legend
 *   #  wall          .  floor        E  exit         (space) void
 *   1  Fox spawn     2  Byte spawn   3  Brick spawn
 *   G  guard         C  camera (sits in a wall)
 *   T  terminal      L  locked door  D  electronic door
 *   Z  laser         $  cash         S  safe
 */
interface Spec {
  id: string;
  name: string;
  briefing: string;
  map: string[];
  guards?: Partial<GuardDef>[];
  cameras?: Partial<CameraDef>[];
  terminals?: Channel[];
  edoors?: Channel[];
  lasers?: Partial<LaserDef>[];
  channels?: Partial<Record<Channel, number>>;
  par: number;
  maxTicks?: number;
}

const ROLE_OF: Record<string, Role> = { '1': 'fox', '2': 'byte', '3': 'brick' };

export function parseLevel(spec: Spec): Level {
  const width = Math.max(...spec.map.map((r) => r.length));
  const height = spec.map.length;
  const lvl: Level = {
    id: spec.id,
    name: spec.name,
    briefing: spec.briefing,
    width,
    height,
    tiles: [],
    crew: [],
    guards: [],
    cameras: [],
    lasers: [],
    terminals: [],
    edoors: [],
    locks: [],
    loot: [],
    channels: { A: 20, B: 20, C: 20, ...spec.channels },
    par: spec.par,
    maxTicks: spec.maxTicks ?? 240,
  };
  spec.map.forEach((row, y) => {
    let out = '';
    for (let x = 0; x < width; x++) {
      const ch = row[x] ?? ' ';
      let tile = '.';
      const n = (arr: unknown[]) => arr.length;
      switch (ch) {
        case '#':
        case ' ':
        case 'E':
          tile = ch;
          break;
        case '1':
        case '2':
        case '3':
          lvl.crew.push({ role: ROLE_OF[ch], x, y });
          break;
        case 'G': {
          const g = spec.guards?.[n(lvl.guards)] ?? {};
          lvl.guards.push({
            id: `g${n(lvl.guards) + 1}`,
            x,
            y,
            facing: g.facing ?? 90,
            speed: g.speed ?? 2,
            route: g.route ?? [{ x, y, wait: 0 }],
            range: g.range ?? 5,
            fov: g.fov ?? 90,
          });
          break;
        }
        case 'C': {
          const c = spec.cameras?.[n(lvl.cameras)] ?? {};
          lvl.cameras.push({
            id: `c${n(lvl.cameras) + 1}`,
            x,
            y,
            channel: c.channel ?? 'A',
            from: c.from ?? 0,
            to: c.to ?? 0,
            period: c.period ?? 0,
            range: c.range ?? 6,
            fov: c.fov ?? 60,
          });
          tile = '#';
          break;
        }
        case 'T':
          lvl.terminals.push({ id: `t${n(lvl.terminals) + 1}`, x, y, channel: spec.terminals?.[n(lvl.terminals)] ?? 'A' });
          break;
        case 'D':
          lvl.edoors.push({ id: `d${n(lvl.edoors) + 1}`, x, y, channel: spec.edoors?.[n(lvl.edoors)] ?? 'A' });
          break;
        case 'L':
          lvl.locks.push({ id: `l${n(lvl.locks) + 1}`, x, y });
          break;
        case 'Z': {
          const list = spec.lasers ?? [];
          const l = list[Math.min(n(lvl.lasers), list.length - 1)] ?? {};
          lvl.lasers.push({
            id: `z${n(lvl.lasers) + 1}`,
            x,
            y,
            channel: l.channel ?? 'B',
            on: l.on ?? 1,
            off: l.off ?? 0,
            offset: l.offset ?? 0,
          });
          break;
        }
        case '$':
          lvl.loot.push({ id: `$${n(lvl.loot) + 1}`, x, y, kind: 'cash' });
          break;
        case 'S':
          lvl.loot.push({ id: `$${n(lvl.loot) + 1}`, x, y, kind: 'safe' });
          break;
        default:
          tile = '.';
      }
      out += tile;
    }
    lvl.tiles.push(out);
  });
  return lvl;
}

const W = (x: number, y: number, wait = 0, look?: number) => ({ x, y, wait, look });

export const CAMPAIGN: Level[] = [
  parseLevel({
    id: 'dry-run',
    name: '01 · Dry Run',
    briefing:
      'Your first job. Click a floor tile to send Fox there, click the cash to grab it, then end on the green EXIT. Drag the time scrubber to rehearse, then hit RUN THE HEIST.',
    map: [
      '################',
      '#1.....#.......#',
      '#......#...$..G#',
      '#......#.......#',
      '#..............#',
      '#......#.......#',
      '#E.....#.......#',
      '################',
    ],
    guards: [{ facing: 90, speed: 2, range: 4, route: [W(14, 2, 2, 90), W(14, 6, 2, 270)] }],
    par: 34,
    maxTicks: 160,
  }),
  parseLevel({
    id: 'night-shift',
    name: '02 · Night Shift',
    briefing:
      'A guard walks the hall. Locked doors block sight while closed, so Fox can pick them unseen. Once they open, timing is everything. Use HOLD UNTIL to wait for his back to turn.',
    map: [
      '################',
      '#....#....#....#',
      '#.1..#....#.$..#',
      '#....L....L....#',
      '#....#....#....#',
      '#E...#....#....#',
      '######....######',
      '     #....#     ',
      '     #....#     ',
      '     #.G..#     ',
      '     ######     ',
    ],
    guards: [{ facing: 270, speed: 2, route: [W(7, 9, 3, 270), W(7, 1, 3, 90)] }],
    par: 54,
  }),
  parseLevel({
    id: 'eyes-everywhere',
    name: '03 · Eyes Everywhere',
    briefing:
      'Meet Byte. Hacking the terminal takes channel A offline for 12 seconds: the camera goes dark and the blue door slides open. When the window closes the door shuts again, so plan a second hack if Fox needs more time.',
    map: [
      '################',
      '#..........#...#',
      '#..........D.S.#',
      '#..........#...#',
      '#.###C##########',
      '#..............#',
      '#12...........T#',
      '#E.............#',
      '################',
    ],
    cameras: [{ channel: 'A', from: 200, to: 340, period: 16, range: 7, fov: 60 }],
    terminals: ['A'],
    edoors: ['A'],
    channels: { A: 24 },
    par: 56,
  }),
  parseLevel({
    id: 'red-lines',
    name: '04 · Red Lines',
    briefing:
      'A corridor of pulsing lasers guards the vault. Step onto a laser tile while it glows and the alarm goes off. Scrub the timeline to read the rhythm, and park Fox on the dark tiles between beams.',
    map: [
      '################',
      '#....########..#',
      '#1...Z.Z.Z.Z...C',
      '#2...########..#',
      '#T..E########.S#',
      '################',
    ],
    cameras: [{ channel: 'A', from: 140, to: 220, period: 12, range: 6, fov: 60 }],
    terminals: ['A'],
    lasers: [
      { channel: 'B', on: 2, off: 2, offset: 0 },
      { channel: 'B', on: 3, off: 2, offset: 1 },
      { channel: 'B', on: 2, off: 3, offset: 3 },
      { channel: 'B', on: 3, off: 3, offset: 2 },
    ],
    channels: { A: 30 },
    par: 44,
  }),
  parseLevel({
    id: 'lights-out',
    name: '05 · Lights Out',
    briefing:
      'Brick takes guards down, but only from behind, and only if no other eyes see the body. Two guards watch the cash room. Take them down quietly, in the right order.',
    map: [
      '################',
      '#......#.......#',
      '#.1....L.......#',
      '#.3....#.G.$..G#',
      '#......#.......#',
      '#E.....#.......#',
      '################',
    ],
    guards: [
      { facing: 180, speed: 2, route: [W(9, 3, 6, 180), W(9, 3, 6, 0)] },
      { facing: 90, speed: 2, route: [W(14, 3, 4, 180), W(14, 1, 3, 90), W(14, 5, 3, 270)] },
    ],
    par: 56,
  }),
  parseLevel({
    id: 'grand-rehearsal',
    name: '06 · The Grand Rehearsal',
    briefing:
      'The whole crew, the whole bag of tricks. A patrol, a camera, a laser gate and a safe that takes Fox five long seconds. There is more than one way in. Find yours.',
    map: [
      '####################',
      '#1.#......#........#',
      '#2.L......D....S...#',
      '#3.#......#........#',
      '#..#......####C#####',
      '#..####Z####.......#',
      '#.................G#',
      '#T................E#',
      '####################',
    ],
    guards: [{ facing: 180, speed: 2, route: [W(18, 6, 4, 180), W(4, 6, 4, 0)] }],
    cameras: [{ channel: 'A', from: 220, to: 320, period: 14, range: 6, fov: 60 }],
    terminals: ['A'],
    edoors: ['A'],
    lasers: [{ channel: 'A', on: 4, off: 3, offset: 0 }],
    channels: { A: 24 },
    par: 60,
  }),
];
