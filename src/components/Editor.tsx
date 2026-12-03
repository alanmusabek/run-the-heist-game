import { useMemo, useState } from 'react';
import type { Channel, GuardDef, Level, Pt, Role } from '../game/types';
import { CHANNELS, emptyPlan } from '../game/types';
import { TICK_SECONDS, fmtTime, simulate, worldOf } from '../game/sim';
import { CHANNEL_COLOR, CREW_EMOJI } from '../game/render';
import { levelToHash, loadCustomLevels, saveCustomLevels, isLevel } from '../game/storage';
import { sfx } from '../game/audio';
import MapCanvas from './MapCanvas';

type Tool =
  | 'select'
  | 'wall'
  | 'floor'
  | 'void'
  | 'exit'
  | 'erase'
  | Role
  | 'guard'
  | 'camera'
  | 'terminal'
  | 'lock'
  | 'edoor'
  | 'laser'
  | 'cash'
  | 'safe';

const TOOLS: { id: Tool; icon: string; label: string; drag?: boolean }[] = [
  { id: 'select', icon: '👆', label: 'Select' },
  { id: 'wall', icon: '▦', label: 'Wall', drag: true },
  { id: 'floor', icon: '▢', label: 'Floor', drag: true },
  { id: 'void', icon: '░', label: 'Void', drag: true },
  { id: 'exit', icon: '🚪', label: 'Exit', drag: true },
  { id: 'erase', icon: '🧽', label: 'Erase', drag: true },
  { id: 'fox', icon: CREW_EMOJI.fox, label: 'Fox' },
  { id: 'byte', icon: CREW_EMOJI.byte, label: 'Byte' },
  { id: 'brick', icon: CREW_EMOJI.brick, label: 'Brick' },
  { id: 'guard', icon: '👮', label: 'Guard' },
  { id: 'camera', icon: '📷', label: 'Camera' },
  { id: 'terminal', icon: '⌨️', label: 'Terminal' },
  { id: 'lock', icon: '🔒', label: 'Locked door' },
  { id: 'edoor', icon: '🚧', label: 'E-door' },
  { id: 'laser', icon: '🔴', label: 'Laser', drag: true },
  { id: 'cash', icon: '💰', label: 'Cash' },
  { id: 'safe', icon: '🧰', label: 'Safe' },
];

const LOOKS: { v: number | undefined; l: string }[] = [
  { v: undefined, l: 'keep' },
  { v: 0, l: '→ E' },
  { v: 90, l: '↓ S' },
  { v: 180, l: '← W' },
  { v: 270, l: '↑ N' },
];

let seq = 0;
const uid = (p: string) => `${p}${Date.now().toString(36).slice(-4)}${(seq++).toString(36)}`;

export function blankLevel(): Level {
  const w = 16;
  const h = 10;
  const tiles = Array.from({ length: h }, (_, y) =>
    Array.from({ length: w }, (_, x) => (x === 0 || y === 0 || x === w - 1 || y === h - 1 ? '#' : '.')).join(''),
  );
  tiles[h - 2] = '#E' + tiles[h - 2].slice(2);
  return {
    id: `custom-${Date.now().toString(36)}`,
    name: 'Untitled Job',
    briefing: 'Describe the job for your crew here.',
    width: w,
    height: h,
    tiles,
    crew: [{ role: 'fox', x: 1, y: 1 }],
    guards: [],
    cameras: [],
    lasers: [],
    terminals: [],
    edoors: [],
    locks: [],
    loot: [{ id: '$a', x: 12, y: 4, kind: 'cash' }],
    channels: { A: 20, B: 20, C: 20 },
    par: 60,
    maxTicks: 240,
    custom: true,
  };
}

const setTile = (l: Level, x: number, y: number, ch: string): Level => ({
  ...l,
  tiles: l.tiles.map((row, ry) => (ry === y ? row.slice(0, x) + ch + row.slice(x + 1) : row)),
});

const at = (p: Pt) => (o: Pt) => o.x === p.x && o.y === p.y;
const notAt = (p: Pt) => (o: Pt) => !(o.x === p.x && o.y === p.y);

function clearObjects(l: Level, p: Pt, keepCrew = false): Level {
  const n = notAt(p);
  return {
    ...l,
    crew: keepCrew ? l.crew : l.crew.filter(n),
    guards: l.guards.filter(n),
    cameras: l.cameras.filter(n),
    lasers: l.lasers.filter(n),
    terminals: l.terminals.filter(n),
    edoors: l.edoors.filter(n),
    locks: l.locks.filter(n),
    loot: l.loot.filter(n),
  };
}

function entityAt(l: Level, p: Pt): string | null {
  const f = at(p);
  return (
    l.guards.find(f)?.id ??
    l.cameras.find(f)?.id ??
    l.lasers.find(f)?.id ??
    l.terminals.find(f)?.id ??
    l.edoors.find(f)?.id ??
    l.locks.find(f)?.id ??
    l.loot.find(f)?.id ??
    null
  );
}

function resize(l: Level, w: number, h: number): Level {
  w = Math.max(6, Math.min(32, w));
  h = Math.max(5, Math.min(22, h));
  const tiles = Array.from({ length: h }, (_, y) =>
    Array.from({ length: w }, (_, x) => {
      const edge = x === 0 || y === 0 || x === w - 1 || y === h - 1;
      const old = l.tiles[y]?.[x];
      if (edge) return old === ' ' ? ' ' : '#';
      return old ?? '.';
    }).join(''),
  );
  const inb = (o: Pt) => o.x > 0 && o.y > 0 && o.x < w - 1 && o.y < h - 1;
  const inbWall = (o: Pt) => o.x >= 0 && o.y >= 0 && o.x < w && o.y < h;
  return {
    ...l,
    width: w,
    height: h,
    tiles,
    crew: l.crew.filter(inb),
    guards: l.guards.filter(inb).map((g) => ({ ...g, route: g.route.filter(inb) })),
    cameras: l.cameras.filter(inbWall),
    lasers: l.lasers.filter(inb),
    terminals: l.terminals.filter(inb),
    edoors: l.edoors.filter(inb),
    locks: l.locks.filter(inb),
    loot: l.loot.filter(inb),
  };
}

interface Props {
  initial: Level;
  onBack: () => void;
  onPlaytest: (l: Level) => void;
}

export default function Editor({ initial, onBack, onPlaytest }: Props) {
  const [level, setLevel] = useState<Level>(initial);
  const [tool, setTool] = useState<Tool>('wall');
  const [selId, setSelId] = useState<string | null>(null);
  const [routeEdit, setRouteEdit] = useState(false);
  const [channel, setChannel] = useState<Channel>('A');
  const [previewT, setPreviewT] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  const [hover, setHover] = useState<Pt | null>(null);

  const res = useMemo(() => simulate(level, emptyPlan()), [level]);
  const world = worldOf(level);

  const say = (m: string) => {
    setMsg(m);
    setTimeout(() => setMsg((cur) => (cur === m ? null : cur)), 2800);
  };

  const sel =
    level.guards.find((g) => g.id === selId) ??
    level.cameras.find((c) => c.id === selId) ??
    level.lasers.find((c) => c.id === selId) ??
    level.terminals.find((c) => c.id === selId) ??
    level.edoors.find((c) => c.id === selId) ??
    null;
  const selKind = selId ? (level.guards.some((g) => g.id === selId) ? 'guard' : level.cameras.some((c) => c.id === selId) ? 'camera' : level.lasers.some((c) => c.id === selId) ? 'laser' : level.terminals.some((c) => c.id === selId) ? 'terminal' : level.edoors.some((c) => c.id === selId) ? 'edoor' : null) : null;

  const update = (fn: (l: Level) => Level) => setLevel((l) => fn(l));

  const paint = (p: Pt, kind: 'down' | 'drag' | 'up') => {
    if (kind === 'up') return;
    const def = TOOLS.find((t) => t.id === tool)!;
    if (kind === 'drag' && !def.drag) return;
    const tileCh = world.tile(p.x, p.y);
    const edge = p.x === 0 || p.y === 0 || p.x === level.width - 1 || p.y === level.height - 1;

    if (tool === 'select') {
      if (routeEdit && selKind === 'guard') {
        if (world.isWall(p.x, p.y)) return say('Guards walk on floor tiles only.');
        update((l) => ({ ...l, guards: l.guards.map((g) => (g.id === selId ? { ...g, route: [...g.route, { x: p.x, y: p.y, wait: 0 }] } : g)) }));
        sfx.place();
        return;
      }
      setSelId(entityAt(level, p));
      setRouteEdit(false);
      sfx.click();
      return;
    }

    const floorOnly = !['wall', 'void', 'camera', 'erase', 'floor', 'exit'].includes(tool);
    if (floorOnly && (tileCh === '#' || tileCh === ' ')) return kind === 'down' ? say('Place that on a floor tile.') : undefined;
    if (edge && !['wall', 'void', 'camera', 'erase'].includes(tool)) return kind === 'down' ? say('The outer ring must stay wall.') : undefined;

    update((l0) => {
      let l = l0;
      switch (tool) {
        case 'wall':
          return setTile(clearObjects(l, p), p.x, p.y, '#');
        case 'void':
          return setTile(clearObjects(l, p), p.x, p.y, ' ');
        case 'floor':
          return setTile({ ...l, cameras: l.cameras.filter(notAt(p)) }, p.x, p.y, '.');
        case 'exit':
          return setTile({ ...clearObjects(l, p, true) }, p.x, p.y, 'E');
        case 'erase':
          return clearObjects(l, p);
        case 'fox':
        case 'byte':
        case 'brick':
          l = clearObjects(l, p);
          return { ...l, crew: [...l.crew.filter((c) => c.role !== tool), { role: tool, x: p.x, y: p.y }].sort((a, b) => ['fox', 'byte', 'brick'].indexOf(a.role) - ['fox', 'byte', 'brick'].indexOf(b.role)) };
        case 'guard': {
          l = clearObjects(l, p, true);
          const g: GuardDef = { id: uid('g'), x: p.x, y: p.y, facing: 90, speed: 2, range: 5, fov: 90, route: [{ x: p.x, y: p.y, wait: 0 }] };
          setTimeout(() => {
            setSelId(g.id);
            setTool('select');
            setRouteEdit(true);
            say('Guard placed. Click floor tiles to draw his patrol route.');
          });
          return { ...l, guards: [...l.guards, g] };
        }
        case 'camera': {
          if (tileCh !== '#') return l;
          // face the open side
          const open = [
            [1, 0, 0],
            [0, 1, 90],
            [-1, 0, 180],
            [0, -1, 270],
          ].find(([dx, dy]) => !world.isWall(p.x + dx, p.y + dy));
          const dir = open ? open[2] : 90;
          const id = uid('c');
          setTimeout(() => setSelId(id));
          return { ...clearObjects(l, p), cameras: [...l.cameras.filter(notAt(p)), { id, x: p.x, y: p.y, channel, from: dir - 45, to: dir + 45, period: 16, range: 6, fov: 60 }] };
        }
        case 'terminal':
          return { ...clearObjects(l, p), terminals: [...l.terminals, { id: uid('t'), x: p.x, y: p.y, channel }] };
        case 'lock':
          return { ...clearObjects(l, p), locks: [...l.locks, { id: uid('l'), x: p.x, y: p.y }] };
        case 'edoor':
          return { ...clearObjects(l, p), edoors: [...l.edoors, { id: uid('d'), x: p.x, y: p.y, channel }] };
        case 'laser': {
          const prev = l.lasers.find((z) => z.id === selId) ?? l.lasers[l.lasers.length - 1];
          return {
            ...clearObjects(l, p, true),
            lasers: [...l.lasers.filter(notAt(p)), { id: uid('z'), x: p.x, y: p.y, channel, on: prev?.on ?? 3, off: prev?.off ?? 3, offset: prev?.offset ?? 0 }],
          };
        }
        case 'cash':
        case 'safe':
          return { ...clearObjects(l, p), loot: [...l.loot, { id: uid('$'), x: p.x, y: p.y, kind: tool }] };
      }
      return l;
    });
    if (tool === 'camera' && tileCh !== '#') say('Cameras mount on walls. Click a wall next to a room.');
    if (kind === 'down') sfx.click();
  };

  // canvas paints walls even on edge for camera mounting
  const problems: string[] = [];
  if (!level.crew.length) problems.push('Add at least one crew member.');
  if (!level.tiles.some((r) => r.includes('E'))) problems.push('Add an EXIT tile.');
  if (!level.loot.length) problems.push('Add some loot (cash or a safe).');
  if (level.locks.length && !level.crew.some((c) => c.role === 'fox')) problems.push('Locked doors need Fox.');
  if (level.terminals.length && !level.crew.some((c) => c.role === 'byte')) problems.push('Terminals need Byte.');
  if (level.loot.some((l) => l.kind === 'safe') && !level.crew.some((c) => c.role === 'fox')) problems.push('Safes need Fox.');
  for (const e of level.edoors) if (!level.terminals.some((t) => t.channel === e.channel)) problems.push(`E-door on channel ${e.channel} has no terminal.`);

  const save = () => {
    const list = loadCustomLevels().filter((l) => l.id !== level.id);
    saveCustomLevels([{ ...level, custom: true }, ...list]);
    sfx.place();
    say('Blueprint saved to “Your blueprints”.');
  };

  const share = async () => {
    const url = `${location.origin}${location.pathname}${levelToHash(level)}`;
    try {
      await navigator.clipboard.writeText(url);
      say('Share link copied! Anyone who opens it can play your level.');
    } catch {
      window.prompt('Copy this link:', url);
    }
  };

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(level, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${level.name.replace(/[^\w-]+/g, '_') || 'level'}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importJson = (file: File) => {
    file.text().then((txt) => {
      try {
        const l = JSON.parse(txt);
        if (!isLevel(l)) throw new Error('bad');
        setLevel({ ...l, custom: true });
        setSelId(null);
        say('Level imported.');
      } catch {
        say('That file is not a Heist Rehearsal level.');
      }
    });
  };

  const setSel = (patch: Record<string, unknown>) =>
    update((l) => {
      const key = ({ guard: 'guards', camera: 'cameras', laser: 'lasers', terminal: 'terminals', edoor: 'edoors' } as const)[selKind!];
      return { ...l, [key]: (l[key] as { id: string }[]).map((o) => (o.id === selId ? { ...o, ...patch } : o)) };
    });

  const deleteSel = () => {
    if (!sel) return;
    update((l) => clearObjects(l, sel, true));
    setSelId(null);
    setRouteEdit(false);
    sfx.remove();
  };

  const num = (v: string, min: number, max: number) => Math.max(min, Math.min(max, Math.round(Number(v) || 0)));

  return (
    <div className="editor">
      <header className="topbar">
        <button className="btn ghost" onClick={onBack}>
          ← Menu
        </button>
        <div className="title-block">
          <h1>Blueprint Editor</h1>
          <span className="muted">Draw a building, place guards, share the job</span>
        </div>
        <div className="ed-actions">
          <button className="btn run" onClick={() => onPlaytest(level)} disabled={problems.length > 0 && !level.crew.length}>
            ▶ Playtest
          </button>
          <button className="btn" onClick={save}>
            💾 Save
          </button>
          <button className="btn" onClick={share}>
            🔗 Share link
          </button>
        </div>
      </header>

      <div className="ed-body">
        <aside className="palette">
          {TOOLS.map((t) => (
            <button
              key={t.id}
              className={`tool ${tool === t.id ? 'on' : ''}`}
              onClick={() => {
                setTool(t.id);
                setRouteEdit(false);
                sfx.click();
              }}
              title={t.label}
            >
              <span>{t.icon}</span>
              <small>{t.label}</small>
            </button>
          ))}
          <div className="chan-pick">
            <small className="muted">Channel for new devices</small>
            <div>
              {CHANNELS.map((c) => (
                <button key={c} className={`chip ${channel === c ? 'on' : ''}`} style={{ borderColor: CHANNEL_COLOR[c], color: CHANNEL_COLOR[c] }} onClick={() => setChannel(c)}>
                  {c}
                </button>
              ))}
            </div>
          </div>
        </aside>

        <section className="board">
          <MapCanvas
            level={level}
            res={res}
            t={previewT}
            showRoutes
            selectedEntity={selId}
            hover={hover}
            onHover={setHover}
            onTile={paint}
            maxHeight={Math.max(300, Math.min(window.innerHeight * 0.66, 640))}
            maxTile={48}
          />
          <div className="preview-bar">
            <span className="muted small">Preview patrols</span>
            <input type="range" min={0} max={Math.min(level.maxTicks, 120)} step={0.25} value={previewT} onChange={(e) => setPreviewT(Number(e.target.value))} />
            <span className="mono">{fmtTime(previewT)}</span>
          </div>
          <div className={`hintbar ${routeEdit ? 'route' : ''}`}>
            {routeEdit ? (
              <span>
                🧭 Route mode: click floor tiles to add waypoints for the selected guard.{' '}
                <button className="chip" onClick={() => setRouteEdit(false)}>
                  Done
                </button>
              </span>
            ) : hover ? (
              <span className="muted">
                ({hover.x}, {hover.y}) · {TOOLS.find((t) => t.id === tool)?.label} tool
              </span>
            ) : (
              <span className="muted">Pick a tool and click or drag on the grid.</span>
            )}
          </div>
          {msg && <div className="toast">{msg}</div>}
        </section>

        <aside className="side">
          {sel && selKind && (
            <div className="inspector">
              <div className="insp-head">
                <b>
                  {selKind === 'guard' ? '👮 Guard' : selKind === 'camera' ? '📷 Camera' : selKind === 'laser' ? '🔴 Laser' : selKind === 'terminal' ? '⌨️ Terminal' : '🚧 E-door'} ({sel.x}, {sel.y})
                </b>
                <button className="chip danger" onClick={deleteSel}>
                  🗑
                </button>
              </div>
              {'channel' in sel && (
                <label className="field">
                  Channel
                  <select value={(sel as { channel: Channel }).channel} onChange={(e) => setSel({ channel: e.target.value })}>
                    {CHANNELS.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
              )}
              {selKind === 'guard' && (() => {
                const g = sel as GuardDef;
                return (
                  <>
                    <label className="field">
                      Pace
                      <select value={g.speed} onChange={(e) => setSel({ speed: Number(e.target.value) })}>
                        <option value={1}>Brisk (1 tile / 0.5s)</option>
                        <option value={2}>Strolling (1 tile / 1s)</option>
                        <option value={3}>Sleepy (1 tile / 1.5s)</option>
                      </select>
                    </label>
                    <label className="field">
                      Sight range {g.range}
                      <input type="range" min={2} max={9} value={g.range} onChange={(e) => setSel({ range: Number(e.target.value) })} />
                    </label>
                    <label className="field">
                      Field of view {g.fov}°
                      <input type="range" min={30} max={180} step={15} value={g.fov} onChange={(e) => setSel({ fov: Number(e.target.value) })} />
                    </label>
                    <div className="route">
                      <div className="insp-row">
                        <b>Patrol route</b>
                        <span className="grow" />
                        <button className={`chip ${routeEdit ? 'on' : ''}`} onClick={() => setRouteEdit((v) => !v)}>
                          {routeEdit ? 'Done' : '+ Add points'}
                        </button>
                        <button className="chip" onClick={() => setSel({ route: [{ x: g.x, y: g.y, wait: 0 }] })}>
                          Reset
                        </button>
                      </div>
                      {g.route.map((w, i) => (
                        <div key={i} className="wp">
                          <span className="mono">
                            {i + 1}. ({w.x},{w.y})
                          </span>
                          <label>
                            wait
                            <input
                              type="number"
                              min={0}
                              max={40}
                              value={w.wait}
                              onChange={(e) => setSel({ route: g.route.map((x, j) => (j === i ? { ...x, wait: num(e.target.value, 0, 40) } : x)) })}
                            />
                          </label>
                          <select
                            value={w.look === undefined ? '' : String(w.look)}
                            onChange={(e) => setSel({ route: g.route.map((x, j) => (j === i ? { ...x, look: e.target.value === '' ? undefined : Number(e.target.value) } : x)) })}
                          >
                            {LOOKS.map((o) => (
                              <option key={o.l} value={o.v === undefined ? '' : o.v}>
                                look {o.l}
                              </option>
                            ))}
                          </select>
                          {g.route.length > 1 && (
                            <button className="chip" onClick={() => setSel({ route: g.route.filter((_, j) => j !== i) })}>
                              ✕
                            </button>
                          )}
                        </div>
                      ))}
                      <small className="muted">Waits are in ticks (½ s). The guard loops through the points forever.</small>
                    </div>
                  </>
                );
              })()}
              {selKind === 'camera' && (() => {
                const c = sel as Level['cameras'][number];
                return (
                  <>
                    <label className="field">
                      Sweep from {c.from}°
                      <input type="range" min={-180} max={360} step={5} value={c.from} onChange={(e) => setSel({ from: Number(e.target.value) })} />
                    </label>
                    <label className="field">
                      Sweep to {c.to}°
                      <input type="range" min={-180} max={360} step={5} value={c.to} onChange={(e) => setSel({ to: Number(e.target.value) })} />
                    </label>
                    <label className="field">
                      Sweep time {(c.period * TICK_SECONDS).toFixed(1)}s {c.period === 0 && '(fixed)'}
                      <input type="range" min={0} max={40} value={c.period} onChange={(e) => setSel({ period: Number(e.target.value) })} />
                    </label>
                    <label className="field">
                      Range {c.range}
                      <input type="range" min={2} max={10} value={c.range} onChange={(e) => setSel({ range: Number(e.target.value) })} />
                    </label>
                    <label className="field">
                      Field of view {c.fov}°
                      <input type="range" min={20} max={120} step={5} value={c.fov} onChange={(e) => setSel({ fov: Number(e.target.value) })} />
                    </label>
                  </>
                );
              })()}
              {selKind === 'laser' && (() => {
                const z = sel as Level['lasers'][number];
                return (
                  <>
                    <label className="field">
                      On for {z.on} ticks
                      <input type="range" min={1} max={12} value={z.on} onChange={(e) => setSel({ on: Number(e.target.value) })} />
                    </label>
                    <label className="field">
                      Off for {z.off} ticks {z.off === 0 && '(always on)'}
                      <input type="range" min={0} max={12} value={z.off} onChange={(e) => setSel({ off: Number(e.target.value) })} />
                    </label>
                    <label className="field">
                      Phase offset {z.offset}
                      <input type="range" min={0} max={12} value={z.offset} onChange={(e) => setSel({ offset: Number(e.target.value) })} />
                    </label>
                    <small className="muted">New lasers copy the selected laser's timing.</small>
                  </>
                );
              })()}
            </div>
          )}

          <div className="inspector">
            <div className="insp-head">
              <b>📐 Level settings</b>
            </div>
            <label className="field">
              Name
              <input value={level.name} maxLength={40} onChange={(e) => update((l) => ({ ...l, name: e.target.value }))} />
            </label>
            <label className="field">
              Briefing
              <textarea rows={3} maxLength={400} value={level.briefing} onChange={(e) => update((l) => ({ ...l, briefing: e.target.value }))} />
            </label>
            <div className="insp-row">
              <span>Size</span>
              <button className="chip" onClick={() => update((l) => resize(l, l.width - 1, l.height))}>
                W−
              </button>
              <b className="mono">{level.width}</b>
              <button className="chip" onClick={() => update((l) => resize(l, l.width + 1, l.height))}>
                W+
              </button>
              <button className="chip" onClick={() => update((l) => resize(l, l.width, l.height - 1))}>
                H−
              </button>
              <b className="mono">{level.height}</b>
              <button className="chip" onClick={() => update((l) => resize(l, l.width, l.height + 1))}>
                H+
              </button>
            </div>
            <label className="field">
              Par time {fmtTime(level.par)}
              <input type="range" min={10} max={level.maxTicks} value={level.par} onChange={(e) => update((l) => ({ ...l, par: Number(e.target.value) }))} />
            </label>
            <label className="field">
              Time limit {fmtTime(level.maxTicks)}
              <input type="range" min={60} max={400} step={10} value={level.maxTicks} onChange={(e) => update((l) => ({ ...l, maxTicks: Number(e.target.value), par: Math.min(l.par, Number(e.target.value)) }))} />
            </label>
            {CHANNELS.map((c) => (
              <label className="field" key={c}>
                <span style={{ color: CHANNEL_COLOR[c] }}>Channel {c} hack lasts {(level.channels[c] * TICK_SECONDS).toFixed(1)}s</span>
                <input type="range" min={4} max={80} value={level.channels[c]} onChange={(e) => update((l) => ({ ...l, channels: { ...l.channels, [c]: Number(e.target.value) } }))} />
              </label>
            ))}
          </div>

          {problems.length > 0 && (
            <div className="inspector warn">
              {problems.map((p) => (
                <div key={p}>⚠ {p}</div>
              ))}
            </div>
          )}

          <div className="insp-row wrap">
            <button className="btn ghost" onClick={exportJson}>
              ⬇ Export JSON
            </button>
            <label className="btn ghost">
              ⬆ Import
              <input type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && importJson(e.target.files[0])} />
            </label>
            <button
              className="btn ghost danger"
              onClick={() => {
                if (confirm('Start a blank blueprint? Unsaved changes will be lost.')) {
                  setLevel(blankLevel());
                  setSelId(null);
                }
              }}
            >
              ✚ New
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}
