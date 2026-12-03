import { memo, useEffect, useRef, useState } from 'react';
import type { Level, Plan, Role } from '../game/types';
import type { Outcome, SimResult } from '../game/sim';
import { DURATION, ROLE_NAME, fmtTime, type InteractKind } from '../game/sim';
import { CHANNEL_COLOR, CREW_COLOR, CREW_EMOJI } from '../game/render';
import { describe } from '../game/plan';

interface Props {
  level: Level;
  plan: Plan;
  res: SimResult;
  t: number;
  roles: Role[];
  role: Role;
  sel: number | null;
  outcome: Outcome | null;
  playing: boolean;
  onSelect: (role: Role, idx: number | null) => void;
  onScrub: (t: number) => void;
}

const LABEL_W = 96;

export default function Timeline(p: Props) {
  const [px, setPx] = useState(14);
  const scroller = useRef<HTMLDivElement>(null);
  const scrubbing = useRef(false);

  const planMax = Math.max(0, ...p.roles.map((r) => (p.res.planEnd[r] >= p.level.maxTicks ? 0 : p.res.planEnd[r])));
  const total = Math.min(p.level.maxTicks, Math.max(80, planMax + 40, Math.ceil(p.t) + 20, (p.outcome?.tick ?? 0) + 20));
  const width = total * px;

  // keep the playhead in view while playing
  useEffect(() => {
    const el = scroller.current;
    if (!el || !p.playing) return;
    const x = LABEL_W + p.t * px;
    if (x > el.scrollLeft + el.clientWidth - 60) el.scrollLeft = x - LABEL_W - 80;
    if (x < el.scrollLeft + LABEL_W) el.scrollLeft = Math.max(0, x - LABEL_W - 40);
  }, [p.t, p.playing, px]);

  const tickFromEvent = (e: React.PointerEvent) => {
    const el = scroller.current!;
    const r = el.getBoundingClientRect();
    const x = e.clientX - r.left + el.scrollLeft - LABEL_W;
    return Math.max(0, Math.min(p.level.maxTicks, x / px));
  };

  const startScrub = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('.tl-block')) return;
    scrubbing.current = true;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    p.onScrub(Math.round(tickFromEvent(e) * 2) / 2);
  };

  return (
    <div className="timeline">
      <div className="tl-zoom">
        <button className="chip" onClick={() => setPx((v) => Math.max(6, v - 3))} aria-label="Zoom out">−</button>
        <button className="chip" onClick={() => setPx((v) => Math.min(30, v + 3))} aria-label="Zoom in">+</button>
      </div>
      <div
        className="tl-scroll"
        ref={scroller}
        onPointerDown={startScrub}
        onPointerMove={(e) => scrubbing.current && p.onScrub(Math.round(tickFromEvent(e) * 2) / 2)}
        onPointerUp={() => (scrubbing.current = false)}
        onPointerCancel={() => (scrubbing.current = false)}
      >
        <div className="tl-inner" style={{ width: width + LABEL_W }}>
          <Ruler total={total} px={px} />
          {p.roles.map((r) => (
            <Row key={r} {...p} r={r} px={px} total={total} />
          ))}
          {p.level.terminals.length > 0 && (
            <div className="tl-row tl-row-thin">
              <div className="tl-label">📡 Offline</div>
              <div className="tl-track">
                {p.res.windows.map((w, i) => (
                  <div
                    key={i}
                    className="tl-window"
                    style={{
                      left: w.start * px,
                      width: Math.max(4, (Math.min(w.end, total) - w.start) * px),
                      background: CHANNEL_COLOR[w.channel] + '33',
                      borderColor: CHANNEL_COLOR[w.channel],
                    }}
                    title={`Channel ${w.channel} offline ${fmtTime(w.start)} → ${fmtTime(w.end)}`}
                  >
                    {w.channel} offline
                  </div>
                ))}
              </div>
            </div>
          )}
          <div className="tl-playhead" style={{ left: LABEL_W + p.t * px }}>
            <span>{fmtTime(p.t)}</span>
          </div>
          {p.outcome && (
            <div
              className={`tl-outcome ${p.outcome.kind}`}
              style={{ left: LABEL_W + p.outcome.tick * px }}
              title={p.outcome.title}
            >
              <span>{p.outcome.kind === 'success' ? '🏁' : '🚨'}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const Ruler = memo(function Ruler({ total, px }: { total: number; px: number }) {
  const marks = [];
  const every = px < 9 ? 20 : 10;
  for (let t = 0; t <= total; t += 2) {
    const major = t % every === 0;
    marks.push(
      <div key={t} className={`tl-mark ${major ? 'major' : ''}`} style={{ left: t * px }}>
        {major && <span>{fmtTime(t).replace(/\.0$/, '')}</span>}
      </div>,
    );
  }
  return (
    <div className="tl-row tl-ruler">
      <div className="tl-label">time</div>
      <div className="tl-track">{marks}</div>
    </div>
  );
});

function Row(p: Props & { r: Role; px: number; total: number }) {
  const { r, px } = p;
  const actions = p.plan[r];
  const spans = p.res.spans[r];
  let cursor = 0;
  const active = p.role === r;
  return (
    <div className={`tl-row ${active ? 'active' : ''}`} style={{ ['--crew' as string]: CREW_COLOR[r] }}>
      <button className="tl-label" onClick={() => p.onSelect(r, null)}>
        <span>{CREW_EMOJI[r]}</span> {ROLE_NAME[r]}
      </button>
      <div className="tl-track" onDoubleClick={() => p.onSelect(r, null)}>
        {actions.length === 0 && <div className="tl-empty">click the map to plan {ROLE_NAME[r]}'s moves</div>}
        {actions.map((a, i) => {
          const s = spans[i];
          const d = describe(p.level, a);
          let start: number;
          let end: number;
          let pending = false;
          if (s?.start == null) {
            pending = true;
            start = cursor;
            end = cursor + 2;
          } else {
            start = s.start;
            end = s.end ?? p.total;
          }
          cursor = end;
          const w = Math.max(10, (end - start) * px);
          const sel = active && p.sel === i;
          return (
            <button
              key={a.id}
              className={`tl-block k-${d.kind} ${sel ? 'sel' : ''} ${s?.blocked ? 'blocked' : ''} ${s?.invalid ? 'invalid' : ''} ${pending ? 'pending' : ''}`}
              style={{ left: start * px, width: w }}
              title={`${d.long}${s?.start != null ? ` · ${fmtTime(start)} → ${s.end != null ? fmtTime(end) : '…'}` : ' · never reached'}${s?.blocked ? ' · waited for a route' : ''}${s?.invalid ? ` · ${s.invalid}` : ''}`}
              onClick={(e) => {
                e.stopPropagation();
                p.onSelect(r, sel ? null : i);
              }}
            >
              {a.type === 'interact' && s?.end != null && d.kind in DURATION && (
                <span className="work" style={{ width: Math.min(w, DURATION[d.kind as InteractKind] * px) }} />
              )}
              <span className="ic">{d.icon}</span>
              {w > 34 && <span className="lb">{d.short}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
