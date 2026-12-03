import type { Channel, Level, Pt, Role } from './types';
import type { Outcome, SimResult, Snapshot } from './sim';
import { viewers, worldOf } from './sim';

export const CREW_COLOR: Record<Role, string> = { fox: '#ff9a3c', byte: '#38e08c', brick: '#b28dff' };
export const CREW_EMOJI: Record<Role, string> = { fox: '🦊', byte: '💻', brick: '💪' };
export const CHANNEL_COLOR: Record<Channel, string> = { A: '#3fb6ff', B: '#ff5ad6', C: '#ffd54a' };

const C = {
  bg: '#061127',
  floor: '#0c1f3f',
  grid: 'rgba(120,180,255,0.07)',
  wall: '#14305a',
  wallEdge: '#6cc1ff',
  exit: '#2ee59d',
  guard: '#ffc857',
  guardCone: '255,200,87',
  camCone: '255,92,138',
  laser: '#ff3355',
  fail: '#ff3355',
};

export interface RenderOpts {
  level: Level;
  res: SimResult;
  /** fractional tick */
  t: number;
  tile: number;
  /** wall-clock ms for idle animations */
  now: number;
  showPaths?: boolean;
  showRoutes?: boolean;
  selected?: Role | null;
  hover?: Pt | null;
  cursor?: Pt | null;
  fail?: Outcome | null;
  selectedEntity?: string | null;
  ghost?: boolean;
}

let hatch: CanvasPattern | null = null;
function wallPattern(ctx: CanvasRenderingContext2D) {
  if (hatch) return hatch;
  const c = document.createElement('canvas');
  c.width = c.height = 12;
  const g = c.getContext('2d')!;
  g.fillStyle = C.wall;
  g.fillRect(0, 0, 12, 12);
  g.strokeStyle = 'rgba(108,193,255,0.18)';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(-2, 14);
  g.lineTo(14, -2);
  g.moveTo(-2, 2);
  g.lineTo(2, -2);
  g.moveTo(10, 14);
  g.lineTo(14, 10);
  g.stroke();
  hatch = ctx.createPattern(c, 'repeat');
  return hatch!;
}

const smooth = (f: number) => f * f * (3 - 2 * f);
const lerp = (a: number, b: number, f: number) => a + (b - a) * f;
const lerpAngle = (a: number, b: number, f: number) => {
  let d = ((b - a + 540) % 360) - 180;
  return a + d * f;
};
const rad = (deg: number) => (deg * Math.PI) / 180;

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function frameAt(res: SimResult, t: number): [Snapshot, Snapshot, number] {
  const last = res.frames.length - 1;
  const i = Math.max(0, Math.min(last, Math.floor(t)));
  const j = Math.min(last, i + 1);
  return [res.frames[i], res.frames[j], Math.max(0, Math.min(1, t - i))];
}

export function drawScene(ctx: CanvasRenderingContext2D, o: RenderOpts) {
  const { level, res, tile: T } = o;
  const world = worldOf(level);
  const [a, b, f] = frameAt(res, o.t);
  const ef = smooth(f);
  const W = level.width;
  const H = level.height;

  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W * T, H * T);

  /* ---- floor & walls */
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const t = world.tile(x, y);
      if (t === ' ') continue;
      if (t === '#') {
        ctx.fillStyle = wallPattern(ctx);
        ctx.fillRect(x * T, y * T, T, T);
      } else {
        ctx.fillStyle = C.floor;
        ctx.fillRect(x * T, y * T, T, T);
        ctx.strokeStyle = C.grid;
        ctx.lineWidth = 1;
        ctx.strokeRect(x * T + 0.5, y * T + 0.5, T - 1, T - 1);
      }
    }
  }
  // blueprint outlines where walls meet open space
  ctx.strokeStyle = C.wallEdge;
  ctx.lineWidth = Math.max(1.5, T / 18);
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!world.isWall(x, y) || world.tile(x, y) === ' ') continue;
      const open = (nx: number, ny: number) => !world.isWall(nx, ny);
      if (open(x, y - 1)) {
        ctx.moveTo(x * T, y * T);
        ctx.lineTo(x * T + T, y * T);
      }
      if (open(x, y + 1)) {
        ctx.moveTo(x * T, y * T + T);
        ctx.lineTo(x * T + T, y * T + T);
      }
      if (open(x - 1, y)) {
        ctx.moveTo(x * T, y * T);
        ctx.lineTo(x * T, y * T + T);
      }
      if (open(x + 1, y)) {
        ctx.moveTo(x * T + T, y * T);
        ctx.lineTo(x * T + T, y * T + T);
      }
    }
  }
  ctx.stroke();

  /* ---- exit */
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (world.tile(x, y) !== 'E') continue;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x * T + 2, y * T + 2, T - 4, T - 4);
      ctx.clip();
      ctx.fillStyle = 'rgba(46,229,157,0.12)';
      ctx.fillRect(x * T, y * T, T, T);
      ctx.strokeStyle = 'rgba(46,229,157,0.35)';
      ctx.lineWidth = 2;
      for (let k = -T; k < T * 2; k += T / 4) {
        ctx.beginPath();
        ctx.moveTo(x * T + k, y * T);
        ctx.lineTo(x * T + k - T, y * T + T);
        ctx.stroke();
      }
      ctx.restore();
      ctx.strokeStyle = C.exit;
      ctx.lineWidth = 2;
      ctx.strokeRect(x * T + 2, y * T + 2, T - 4, T - 4);
      if (T >= 26) {
        ctx.fillStyle = C.exit;
        ctx.font = `bold ${Math.round(T * 0.26)}px "IBM Plex Mono", monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('EXIT', x * T + T / 2, y * T + T / 2);
      }
    }
  }

  /* ---- vision cones (exact tiles the sim checks) */
  for (const v of viewers(level, a)) {
    const vis = world.visible(a, v.x, v.y, v.facing, v.fov, v.range);
    if (!vis.size) continue;
    const rgb = v.kind === 'camera' ? C.camCone : C.guardCone;
    ctx.save();
    ctx.beginPath();
    vis.forEach((k) => {
      const x = k % W;
      const y = (k - x) / W;
      ctx.rect(x * T, y * T, T, T);
    });
    ctx.clip();
    let vx = v.x;
    let vy = v.y;
    if (v.kind === 'guard') {
      const gi = level.guards.findIndex((g) => g.id === v.id);
      vx = lerp(a.guards[gi].x, b.guards[gi].x, ef);
      vy = lerp(a.guards[gi].y, b.guards[gi].y, ef);
    }
    const cx = vx * T + T / 2;
    const cy = vy * T + T / 2;
    const grad = ctx.createRadialGradient(cx, cy, T * 0.3, cx, cy, (v.range + 0.6) * T);
    grad.addColorStop(0, `rgba(${rgb},0.42)`);
    grad.addColorStop(1, `rgba(${rgb},0.10)`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W * T, H * T);
    ctx.restore();
  }

  /* ---- guard routes */
  if (o.showRoutes) {
    ctx.save();
    ctx.setLineDash([T / 6, T / 6]);
    ctx.lineWidth = 1.5;
    for (const g of level.guards) {
      if (g.route.length < 2 && !(g.route.length === 1 && (g.route[0].x !== g.x || g.route[0].y !== g.y))) continue;
      const sel = o.selectedEntity === g.id;
      ctx.strokeStyle = sel ? 'rgba(255,200,87,0.9)' : 'rgba(255,200,87,0.3)';
      ctx.beginPath();
      const pts = g.route;
      ctx.moveTo(pts[0].x * T + T / 2, pts[0].y * T + T / 2);
      for (let i = 1; i <= pts.length; i++) {
        const p = pts[i % pts.length];
        ctx.lineTo(p.x * T + T / 2, p.y * T + T / 2);
      }
      ctx.stroke();
      ctx.fillStyle = sel ? 'rgba(255,200,87,0.9)' : 'rgba(255,200,87,0.35)';
      pts.forEach((p, i) => {
        ctx.beginPath();
        ctx.arc(p.x * T + T / 2, p.y * T + T / 2, T / 10, 0, Math.PI * 2);
        ctx.fill();
        if (sel) {
          ctx.font = `${Math.round(T * 0.25)}px "IBM Plex Mono", monospace`;
          ctx.fillText(String(i + 1), p.x * T + T * 0.75, p.y * T + T * 0.3);
        }
      });
    }
    ctx.restore();
  }

  /* ---- static objects */
  const isHoriz = (x: number, y: number) => world.isWall(x - 1, y) && world.isWall(x + 1, y);

  for (const tm of level.terminals) {
    const off = world.channelOff(a, tm.channel);
    const x = tm.x * T;
    const y = tm.y * T;
    ctx.fillStyle = '#0a1628';
    roundRect(ctx, x + T * 0.14, y + T * 0.18, T * 0.72, T * 0.64, T * 0.08);
    ctx.fill();
    ctx.strokeStyle = CHANNEL_COLOR[tm.channel];
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = off ? 'rgba(46,229,157,0.85)' : CHANNEL_COLOR[tm.channel];
    ctx.globalAlpha = off ? 1 : 0.55 + 0.25 * Math.sin(o.now / 300 + tm.x);
    ctx.fillRect(x + T * 0.24, y + T * 0.28, T * 0.52, T * 0.3);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#061127';
    ctx.font = `bold ${Math.round(T * 0.22)}px "IBM Plex Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(off ? 'OK' : tm.channel, x + T / 2, y + T * 0.44);
    ctx.fillStyle = 'rgba(108,193,255,0.5)';
    ctx.fillRect(x + T * 0.3, y + T * 0.66, T * 0.4, T * 0.06);
  }

  for (const l of level.locks) {
    const open = a.openLocks.includes(l.id);
    const x = l.x * T;
    const y = l.y * T;
    const horiz = isHoriz(l.x, l.y);
    ctx.save();
    ctx.translate(x + T / 2, y + T / 2);
    if (!horiz) ctx.rotate(Math.PI / 2);
    if (open) {
      ctx.strokeStyle = '#a5713f';
      ctx.lineWidth = T * 0.1;
      ctx.beginPath();
      ctx.moveTo(-T / 2, 0);
      ctx.lineTo(-T / 2 + T * 0.35, -T * 0.35);
      ctx.stroke();
    } else {
      ctx.fillStyle = '#8a5a2b';
      ctx.fillRect(-T / 2, -T * 0.14, T, T * 0.28);
      ctx.strokeStyle = '#d9a066';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(-T / 2, -T * 0.14, T, T * 0.28);
    }
    ctx.restore();
    if (!open) {
      // padlock
      const cx = x + T / 2;
      const cy = y + T / 2;
      ctx.strokeStyle = '#ffd27a';
      ctx.lineWidth = Math.max(1.5, T * 0.05);
      ctx.beginPath();
      ctx.arc(cx, cy - T * 0.06, T * 0.1, Math.PI, 0);
      ctx.stroke();
      ctx.fillStyle = '#ffd27a';
      ctx.fillRect(cx - T * 0.14, cy - T * 0.06, T * 0.28, T * 0.2);
    }
  }

  for (const d of level.edoors) {
    const open = world.edoorOpen(a, d.id);
    const x = d.x * T;
    const y = d.y * T;
    const horiz = isHoriz(d.x, d.y);
    ctx.save();
    ctx.translate(x + T / 2, y + T / 2);
    if (!horiz) ctx.rotate(Math.PI / 2);
    const col = CHANNEL_COLOR[d.channel];
    const gap = open ? T * 0.42 : 0;
    ctx.fillStyle = '#1d3b66';
    ctx.strokeStyle = col;
    ctx.lineWidth = 2;
    ctx.fillRect(-T / 2, -T * 0.16, T / 2 - gap, T * 0.32);
    ctx.strokeRect(-T / 2, -T * 0.16, T / 2 - gap, T * 0.32);
    ctx.fillRect(gap, -T * 0.16, T / 2 - gap, T * 0.32);
    ctx.strokeRect(gap, -T * 0.16, T / 2 - gap, T * 0.32);
    if (!open) {
      ctx.fillStyle = col;
      ctx.fillRect(-T * 0.04, -T * 0.16, T * 0.08, T * 0.32);
    }
    ctx.restore();
  }

  level.lasers.forEach((l, i) => {
    const on = a.lasersOn[i];
    const x = l.x * T;
    const y = l.y * T;
    // beam runs across the corridor: between the two walls that flank this tile
    const vertical = world.isWall(l.x, l.y - 1) || world.isWall(l.x, l.y + 1);
    const x1 = vertical ? x + T / 2 : x;
    const y1 = vertical ? y : y + T / 2;
    const x2 = vertical ? x + T / 2 : x + T;
    const y2 = vertical ? y + T : y + T / 2;
    ctx.fillStyle = CHANNEL_COLOR[l.channel];
    const em = T * 0.14;
    ctx.fillRect(x1 - em / 2, y1 - em / 2, em, em);
    ctx.fillRect(x2 - em / 2, y2 - em / 2, em, em);
    ctx.save();
    if (on) {
      ctx.shadowColor = C.laser;
      ctx.shadowBlur = T * 0.4;
      ctx.strokeStyle = C.laser;
      ctx.globalAlpha = 0.8 + 0.2 * Math.sin(o.now / 40 + i);
      ctx.lineWidth = Math.max(2, T * 0.08);
    } else {
      ctx.strokeStyle = 'rgba(255,51,85,0.35)';
      ctx.setLineDash([3, 4]);
      ctx.lineWidth = 1;
    }
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.restore();
  });

  for (const lt of level.loot) {
    const taken = a.taken.includes(lt.id);
    const x = lt.x * T;
    const y = lt.y * T;
    if (lt.kind === 'safe') {
      ctx.fillStyle = '#3a4a63';
      roundRect(ctx, x + T * 0.12, y + T * 0.12, T * 0.76, T * 0.76, T * 0.08);
      ctx.fill();
      ctx.strokeStyle = '#9fb3cf';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x + T / 2, y + T / 2, T * 0.18, 0, Math.PI * 2);
      ctx.strokeStyle = taken ? '#5b6b83' : '#ffd54a';
      ctx.stroke();
      if (!taken) {
        const ang = o.now / 900;
        ctx.beginPath();
        ctx.moveTo(x + T / 2, y + T / 2);
        ctx.lineTo(x + T / 2 + Math.cos(ang) * T * 0.15, y + T / 2 + Math.sin(ang) * T * 0.15);
        ctx.stroke();
      } else {
        ctx.fillStyle = '#061127';
        ctx.fillRect(x + T * 0.2, y + T * 0.2, T * 0.6, T * 0.6);
      }
    } else if (!taken) {
      const bob = Math.sin(o.now / 400 + lt.x) * T * 0.03;
      ctx.save();
      ctx.shadowColor = '#ffd54a';
      ctx.shadowBlur = T * 0.35;
      ctx.fillStyle = '#e8b931';
      ctx.beginPath();
      ctx.ellipse(x + T / 2, y + T * 0.58 + bob, T * 0.28, T * 0.24, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#c99a1e';
      ctx.fillRect(x + T * 0.4, y + T * 0.24 + bob, T * 0.2, T * 0.12);
      ctx.fillStyle = '#3b2a00';
      ctx.font = `bold ${Math.round(T * 0.32)}px "IBM Plex Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('$', x + T / 2, y + T * 0.6 + bob);
    }
  }

  level.cameras.forEach((c, i) => {
    const off = world.channelOff(a, c.channel);
    const ang = rad(lerpAngle(a.camAngles[i], b.camAngles[i], ef));
    const cx = c.x * T + T / 2;
    const cy = c.y * T + T / 2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    ctx.fillStyle = off ? '#3a4a63' : '#e7ecf5';
    roundRect(ctx, -T * 0.22, -T * 0.14, T * 0.46, T * 0.28, T * 0.06);
    ctx.fill();
    ctx.fillStyle = off ? '#5b6b83' : '#ff5c8a';
    ctx.beginPath();
    ctx.arc(T * 0.26, 0, T * 0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = CHANNEL_COLOR[c.channel];
    ctx.beginPath();
    ctx.arc(cx - T * 0.3, cy - T * 0.3, T * 0.07, 0, Math.PI * 2);
    ctx.fill();
    if (!off && Math.floor(o.now / 500) % 2 === 0) {
      ctx.fillStyle = '#ff3355';
      ctx.beginPath();
      ctx.arc(cx + T * 0.3, cy - T * 0.3, T * 0.05, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  /* ---- planned paths */
  if (o.showPaths) {
    const roles = level.crew.map((c) => c.role);
    roles.forEach((role, ri) => {
      const end = Math.min(res.planEnd[role], res.frames.length - 1);
      if (end <= 0) return;
      const off = (ri - (roles.length - 1) / 2) * T * 0.08;
      ctx.save();
      ctx.strokeStyle = CREW_COLOR[role];
      ctx.globalAlpha = o.selected && o.selected !== role ? 0.3 : 0.85;
      ctx.lineWidth = Math.max(1.5, T * 0.06);
      ctx.setLineDash([T * 0.16, T * 0.12]);
      ctx.lineJoin = 'round';
      ctx.beginPath();
      let px = -1;
      let py = -1;
      for (let t = 0; t <= end; t++) {
        const c = res.frames[t].crew.find((c) => c.role === role)!;
        if (c.x === px && c.y === py) continue;
        const X = c.x * T + T / 2 + off;
        const Y = c.y * T + T / 2 + off;
        if (px < 0) ctx.moveTo(X, Y);
        else ctx.lineTo(X, Y);
        px = c.x;
        py = c.y;
      }
      ctx.stroke();
      ctx.restore();
    });
  }

  /* ---- planning cursor */
  if (o.cursor && o.selected) {
    const x = o.cursor.x * T + T / 2;
    const y = o.cursor.y * T + T / 2;
    ctx.save();
    ctx.strokeStyle = CREW_COLOR[o.selected];
    ctx.setLineDash([4, 4]);
    ctx.lineDashOffset = -o.now / 60;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, T * 0.44, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  /* ---- guards */
  level.guards.forEach((g, i) => {
    const ga = a.guards[i];
    const gb = b.guards[i];
    const x = lerp(ga.x, gb.x, ef) * T + T / 2;
    const y = lerp(ga.y, gb.y, ef) * T + T / 2;
    const face = rad(lerpAngle(ga.facing, gb.facing, Math.min(1, ef * 2)));
    if (ga.down) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(0.5);
      ctx.fillStyle = '#7d6a45';
      ctx.beginPath();
      ctx.ellipse(0, 0, T * 0.34, T * 0.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#e7ecf5';
      ctx.font = `bold ${Math.round(T * 0.26)}px "IBM Plex Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('zz', x + T * 0.22, y - T * 0.3 - Math.sin(o.now / 400) * 2);
      return;
    }
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(face);
    // flashlight
    ctx.fillStyle = 'rgba(255,240,180,0.9)';
    ctx.fillRect(T * 0.2, -T * 0.06, T * 0.2, T * 0.12);
    // body
    ctx.fillStyle = C.guard;
    ctx.beginPath();
    ctx.arc(0, 0, T * 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#3d2c00';
    ctx.lineWidth = 2;
    ctx.stroke();
    // cap brim
    ctx.fillStyle = '#20314f';
    ctx.beginPath();
    ctx.arc(0, 0, T * 0.18, -Math.PI / 2, Math.PI / 2);
    ctx.fill();
    ctx.restore();
    if (o.selectedEntity === g.id) {
      ctx.strokeStyle = '#fff';
      ctx.setLineDash([3, 3]);
      ctx.strokeRect(ga.x * T + 1, ga.y * T + 1, T - 2, T - 2);
      ctx.setLineDash([]);
    }
  });

  /* ---- crew */
  const crewList = level.crew;
  crewList.forEach((cd, i) => {
    const ca = a.crew[i];
    const cb = b.crew[i];
    if (ca.status === 'escaped') return;
    const fade = cb.status === 'escaped' ? 1 - ef : 1;
    const x = lerp(ca.x, cb.x, ef) * T + T / 2;
    const y = lerp(ca.y, cb.y, ef) * T + T / 2;
    const col = CREW_COLOR[cd.role];
    ctx.save();
    ctx.globalAlpha = fade * (o.ghost ? 0.55 : 1);
    if (o.selected === cd.role) {
      ctx.shadowColor = col;
      ctx.shadowBlur = T * 0.5;
    }
    ctx.fillStyle = '#081426';
    ctx.beginPath();
    ctx.arc(x, y, T * 0.36, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = col;
    ctx.lineWidth = Math.max(2, T * 0.08);
    ctx.stroke();
    // work progress ring
    const working = cb.working ?? ca.working;
    if (working) {
      const p = Math.min(1, (cb.working ? cb.progress : 1) * 1);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = Math.max(2, T * 0.07);
      ctx.beginPath();
      ctx.arc(x, y, T * 0.46, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * lerp(ca.working ? ca.progress : 0, p, ef));
      ctx.stroke();
    }
    ctx.font = `${Math.round(T * 0.4)}px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(CREW_EMOJI[cd.role], x, y + T * 0.02);
    if (ca.carrying > 0 || cb.carrying > 0) {
      ctx.fillStyle = '#ffd54a';
      ctx.beginPath();
      ctx.arc(x + T * 0.28, y + T * 0.28, T * 0.13, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#3b2a00';
      ctx.font = `bold ${Math.round(T * 0.18)}px "IBM Plex Mono", monospace`;
      ctx.fillText('$', x + T * 0.28, y + T * 0.29);
    }
    if (cb.blocked) {
      ctx.fillStyle = '#ff3355';
      ctx.font = `bold ${Math.round(T * 0.3)}px "IBM Plex Mono", monospace`;
      ctx.fillText('?', x + T * 0.32, y - T * 0.32);
    }
    ctx.restore();
  });

  /* ---- failure highlight */
  if (o.fail && o.fail.kind === 'fail' && o.fail.at && Math.abs(o.t - o.fail.tick) < 6) {
    const pulse = 0.5 + 0.5 * Math.sin(o.now / 120);
    const x = o.fail.at.x * T + T / 2;
    const y = o.fail.at.y * T + T / 2;
    ctx.save();
    ctx.strokeStyle = C.fail;
    ctx.lineWidth = 3;
    ctx.globalAlpha = 0.6 + 0.4 * pulse;
    ctx.beginPath();
    ctx.arc(x, y, T * (0.55 + 0.15 * pulse), 0, Math.PI * 2);
    ctx.stroke();
    if (o.fail.by) {
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(o.fail.by.x * T + T / 2, o.fail.by.y * T + T / 2);
      ctx.lineTo(x, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  /* ---- hover */
  if (o.hover) {
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 2;
    ctx.setLineDash([]);
    ctx.strokeRect(o.hover.x * T + 1, o.hover.y * T + 1, T - 2, T - 2);
  }

  /* ---- selected entity (editor) */
  if (o.selectedEntity) {
    const e = world.byId.get(o.selectedEntity) ?? level.lasers.find((l) => l.id === o.selectedEntity);
    if (e) {
      ctx.strokeStyle = '#fff';
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 2;
      ctx.strokeRect(e.x * T + 1, e.y * T + 1, T - 2, T - 2);
      ctx.setLineDash([]);
    }
  }
}
