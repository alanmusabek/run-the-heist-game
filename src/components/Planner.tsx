import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Action, Level, Plan, Pt, Role } from '../game/types';
import { emptyPlan } from '../game/types';
import { ROLE_NAME, TICK_SECONDS, fmtTime, newId, planCursor, simulate, type Outcome } from '../game/sim';
import { CREW_COLOR, CREW_EMOJI, frameAt } from '../game/render';
import { SKILLS, describe, intentAt } from '../game/plan';
import { loadPlan, loadProgress, savePlan, saveProgress } from '../game/storage';
import { sfx } from '../game/audio';
import MapCanvas from './MapCanvas';
import Timeline from './Timeline';

interface Props {
  level: Level;
  onBack: () => void;
  backLabel?: string;
  onNext?: () => void;
}

const BASE_TPS = 4; // ticks per second at 1x

export default function Planner({ level, onBack, backLabel = 'Levels', onNext }: Props) {
  const roles = useMemo(() => level.crew.map((c) => c.role), [level]);
  const [plan, setPlan] = useState<Plan>(() => loadPlan(level.id));
  const [hist, setHist] = useState<{ past: Plan[]; future: Plan[] }>({ past: [], future: [] });
  const [role, setRole] = useState<Role>(roles[0] ?? 'fox');
  const [sel, setSel] = useState<number | null>(null);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState<false | 'preview' | 'run'>(false);
  const [speed, setSpeed] = useState(1);
  const [lastRun, setLastRun] = useState<{ key: string; outcome: Outcome } | null>(null);
  const [modal, setModal] = useState<Outcome | null>(null);
  const [hover, setHover] = useState<Pt | null>(null);
  const [toast, setToast] = useState<{ text: string; id: number } | null>(null);
  const [attempts, setAttempts] = useState(() => loadProgress()[level.id]?.attempts ?? 0);
  const [briefOpen, setBriefOpen] = useState(true);

  const res = useMemo(() => simulate(level, plan), [level, plan]);
  const planKey = useMemo(() => JSON.stringify(plan), [plan]);
  const shownOutcome = lastRun?.key === planKey ? lastRun.outcome : null;
  const running = playing === 'run';

  const flash = useCallback((text: string) => setToast({ text, id: Date.now() }), []);
  useEffect(() => {
    if (!toast) return;
    const h = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(h);
  }, [toast]);

  /* ---------------------------------------------------------------- editing */
  const commit = useCallback(
    (next: Plan) => {
      setHist((h) => ({ past: [...h.past.slice(-60), plan], future: [] }));
      setPlan(next);
      savePlan(level.id, next);
    },
    [plan, level.id],
  );

  const undo = () => {
    if (!hist.past.length) return;
    const prev = hist.past[hist.past.length - 1];
    setHist({ past: hist.past.slice(0, -1), future: [plan, ...hist.future] });
    setPlan(prev);
    savePlan(level.id, prev);
    setSel(null);
    sfx.remove();
  };
  const redo = () => {
    if (!hist.future.length) return;
    const next = hist.future[0];
    setHist({ past: [...hist.past, plan], future: hist.future.slice(1) });
    setPlan(next);
    savePlan(level.id, next);
    setSel(null);
    sfx.place();
  };

  const insert = (a: Action) => {
    const list = plan[role];
    const idx = sel !== null ? sel + 1 : list.length;
    commit({ ...plan, [role]: [...list.slice(0, idx), a, ...list.slice(idx)] });
    setSel(idx);
    sfx.place();
  };

  const updateSel = (fn: (a: Action) => Action | null) => {
    if (sel === null) return;
    const list = plan[role].slice();
    const n = fn(list[sel]);
    if (n) list[sel] = n;
    else list.splice(sel, 1);
    commit({ ...plan, [role]: list });
    if (!n) {
      setSel(list.length ? Math.min(sel, list.length - 1) : null);
      sfx.remove();
    }
  };

  const moveSel = (dir: -1 | 1) => {
    if (sel === null) return;
    const list = plan[role].slice();
    const j = sel + dir;
    if (j < 0 || j >= list.length) return;
    [list[sel], list[j]] = [list[j], list[sel]];
    commit({ ...plan, [role]: list });
    setSel(j);
    sfx.click();
  };

  const addWait = () => {
    const cur = sel !== null ? plan[role][sel] : null;
    if (cur?.type === 'wait') updateSel((a) => (a.type === 'wait' ? { ...a, ticks: a.ticks + 2 } : a));
    else insert({ id: newId(), type: 'wait', ticks: 2 });
  };
  const addHold = () => {
    const tick = Math.round(t);
    if (tick <= 0) return flash('Drag the playhead to the moment you want to wait for first.');
    insert({ id: newId(), type: 'until', tick });
  };

  const clearRole = () => {
    if (!plan[role].length) return;
    commit({ ...plan, [role]: [] });
    setSel(null);
    sfx.remove();
  };

  const selectRole = (r: Role, idx: number | null = null) => {
    setRole(r);
    setSel(idx);
    sfx.click();
  };

  /* ------------------------------------------------------------- map input */
  const shownFrame = frameAt(res, t)[0];
  const intent = hover && !running ? intentAt(level, shownFrame, role, hover) : null;

  const onTile = (p: Pt, kind: 'down' | 'drag' | 'up') => {
    if (kind !== 'down' || running) return;
    // clicking a crew member selects them
    const who = shownFrame.crew.find((c) => c.x === p.x && c.y === p.y && c.status !== 'escaped' && c.role !== role);
    const it = intentAt(level, shownFrame, role, p);
    if (who && it.action?.type === 'move') {
      selectRole(who.role);
      return;
    }
    if (!it.ok || !it.action) {
      sfx.deny();
      flash(it.label);
      return;
    }
    setPlaying(false);
    insert(it.action);
  };

  /* -------------------------------------------------------------- playback */
  const raf = useRef(0);
  const tRef = useRef(t);
  tRef.current = t;
  const eventsRef = useRef(res.events);
  eventsRef.current = res.events;

  const finishRun = useCallback(
    (o: Outcome) => {
      setPlaying(false);
      setT(o.tick);
      setLastRun({ key: planKey, outcome: o });
      if (o.kind === 'success') {
        sfx.win();
        const prog = loadProgress();
        const prev = prog[level.id] ?? { stars: 0, best: null, attempts: 0 };
        const stars = 1 + (o.tick <= level.par ? 1 : 0) + (attempts <= 3 ? 1 : 0);
        prog[level.id] = {
          attempts: prev.attempts,
          stars: Math.max(prev.stars, stars),
          best: prev.best === null ? o.tick : Math.min(prev.best, o.tick),
        };
        saveProgress(prog);
      } else sfx.alarm();
      setTimeout(() => setModal(o), 650);
    },
    [planKey, level.id, level.par, attempts],
  );

  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    const stopAt = playing === 'run' ? res.outcome.tick : Math.min(res.outcome.tick, level.maxTicks);
    const step = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const prev = tRef.current;
      let next = prev + dt * BASE_TPS * speed;
      // event pings while the run plays
      for (const e of eventsRef.current) if (e.kind !== 'alarm' && e.tick > prev && e.tick <= next) sfx.event();
      if (next >= stopAt) {
        next = stopAt;
        if (playing === 'run') {
          finishRun(res.outcome);
          return;
        }
        setPlaying(false);
        setT(next);
        return;
      }
      setT(next);
      raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf.current);
  }, [playing, speed, res, level.maxTicks, finishRun]);

  const runHeist = () => {
    if (roles.every((r) => plan[r].length === 0)) {
      sfx.deny();
      return flash('Plan something first: click the map to give your crew orders.');
    }
    const prog = loadProgress();
    const prev = prog[level.id] ?? { stars: 0, best: null, attempts: 0 };
    prog[level.id] = { ...prev, attempts: prev.attempts + 1 };
    saveProgress(prog);
    setAttempts(prev.attempts + 1);
    setModal(null);
    setSel(null);
    setT(0);
    sfx.go();
    setPlaying('run');
  };

  const togglePreview = () => {
    if (playing) return setPlaying(false);
    if (t >= res.outcome.tick - 0.01) setT(0);
    setPlaying('preview');
  };

  const scrub = (v: number) => {
    if (running) return;
    setPlaying(false);
    setT(v);
  };

  /* ------------------------------------------------------------- keyboard */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input,textarea,select')) return;
      if (modal) {
        if (e.key === 'Escape') setModal(null);
        return;
      }
      if (e.key === ' ') {
        e.preventDefault();
        if (!running) togglePreview();
      } else if (e.key === 'Enter' || e.key.toLowerCase() === 'r') {
        if (!running) runHeist();
      } else if (['1', '2', '3'].includes(e.key)) {
        const r = roles[Number(e.key) - 1];
        if (r) selectRole(r);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && sel !== null) {
        e.preventDefault();
        updateSel(() => null);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      } else if (e.key === 'ArrowRight') scrub(Math.min(level.maxTicks, Math.floor(t) + (e.shiftKey ? 10 : 1)));
      else if (e.key === 'ArrowLeft') scrub(Math.max(0, Math.ceil(t) - (e.shiftKey ? 10 : 1)));
      else if (e.key.toLowerCase() === 'w') addWait();
      else if (e.key.toLowerCase() === 'h') addHold();
      else if (e.key === 'Escape') setSel(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  /* ------------------------------------------------------------------ view */
  const cursor = planCursor(res, role);
  const selAction = sel !== null ? plan[role][sel] : null;
  const selSpan = sel !== null ? res.spans[role][sel] : null;
  const log = res.events.filter((e) => e.tick <= t && (e.kind !== 'alarm' || shownOutcome));
  const progress = loadProgress()[level.id];

  return (
    <div className={`planner ${running ? 'is-running' : ''}`}>
      <header className="topbar">
        <button className="btn ghost" onClick={onBack}>
          ← {backLabel}
        </button>
        <div className="title-block">
          <h1>{level.name}</h1>
          <span className="muted">
            Par {fmtTime(level.par)} · Runs {attempts}
            {progress?.best != null && ` · Best ${fmtTime(progress.best)}`}
          </span>
        </div>
        <div className={`clock ${running ? 'live' : ''}`}>
          {running && <span className="rec">● LIVE</span>}
          {fmtTime(t)}
        </div>
      </header>

      <div className="stage">
        <section className="board">
          <MapCanvas
            level={level}
            res={res}
            t={t}
            showPaths={!running}
            showRoutes={!running}
            selected={running ? null : role}
            hover={running ? null : hover}
            cursor={running ? null : cursor}
            fail={shownOutcome}
            onTile={onTile}
            onHover={setHover}
            maxHeight={Math.max(300, Math.min(window.innerHeight * 0.58, 620))}
          />
          <div className={`hintbar ${intent && !intent.ok ? 'bad' : ''}`}>
            {running ? (
              <span>🎬 The heist is live. Watch it unfold…</span>
            ) : intent ? (
              <span>
                <b style={{ color: CREW_COLOR[role] }}>{ROLE_NAME[role]}:</b> {intent.label}
              </span>
            ) : (
              <span className="muted">
                Planning for <b style={{ color: CREW_COLOR[role] }}>{ROLE_NAME[role]}</b>. Click the map to add orders
                {sel !== null ? ` after #${sel + 1}` : ''}. Scrub the timeline to rehearse.
              </span>
            )}
          </div>
          {toast && (
            <div className="toast" key={toast.id}>
              {toast.text}
            </div>
          )}
        </section>

        <aside className="side">
          <div className="crew-cards">
            {roles.map((r, i) => {
              const c = shownFrame.crew.find((c) => c.role === r)!;
              const status =
                c.status === 'escaped'
                  ? 'escaped ✓'
                  : c.working
                    ? `working ${Math.round(c.progress * 100)}%`
                    : c.blocked
                      ? 'waiting for a route…'
                      : c.status === 'idle'
                        ? 'idle'
                        : 'on the move';
              return (
                <button
                  key={r}
                  className={`crew-card ${role === r ? 'on' : ''}`}
                  style={{ ['--crew' as string]: CREW_COLOR[r] }}
                  onClick={() => selectRole(r)}
                  disabled={running}
                >
                  <span className="avatar">{CREW_EMOJI[r]}</span>
                  <span className="who">
                    <b>
                      {ROLE_NAME[r]} <kbd>{i + 1}</kbd>
                    </b>
                    <small>{SKILLS[r].can}</small>
                    <small className="muted">
                      {plan[r].length} orders · done {res.planEnd[r] >= level.maxTicks ? 'never' : fmtTime(res.planEnd[r])} · {status}
                    </small>
                  </span>
                </button>
              );
            })}
          </div>

          <div className="tools">
            <button className="btn" onClick={addWait} disabled={running} title="W">
              ⏸ Wait +1s
            </button>
            <button className="btn" onClick={addHold} disabled={running} title="H">
              ⏱ Hold until {fmtTime(Math.round(t))}
            </button>
            <button className="btn ghost" onClick={undo} disabled={running || !hist.past.length} title="Ctrl+Z">
              ↶ Undo
            </button>
            <button className="btn ghost" onClick={redo} disabled={running || !hist.future.length} title="Ctrl+Y">
              ↷ Redo
            </button>
            <button className="btn ghost danger" onClick={clearRole} disabled={running || !plan[role].length}>
              ✖ Clear {ROLE_NAME[role]}
            </button>
          </div>

          {selAction && selSpan && !running && (
            <div className="inspector" style={{ ['--crew' as string]: CREW_COLOR[role] }}>
              <div className="insp-head">
                <span>
                  #{sel! + 1} {describe(level, selAction).icon} <b>{describe(level, selAction).long}</b>
                </span>
                <button className="chip" onClick={() => setSel(null)} aria-label="Deselect">
                  ✕
                </button>
              </div>
              <div className="muted small">
                {selSpan.start == null
                  ? 'Never reached: the heist ends before this order.'
                  : `${fmtTime(selSpan.start)} → ${selSpan.end != null ? fmtTime(selSpan.end) : 'never finishes'}`}
                {selSpan.blocked && ' · waited for a blocked route'}
                {selSpan.invalid && ` · skipped: ${selSpan.invalid}`}
              </div>
              <div className="insp-row">
                {selAction.type === 'wait' && (
                  <>
                    <button className="chip" onClick={() => updateSel((a) => (a.type === 'wait' ? { ...a, ticks: Math.max(1, a.ticks - 1) } : a))}>
                      −0.5s
                    </button>
                    <b>{selAction.ticks * TICK_SECONDS}s</b>
                    <button className="chip" onClick={() => updateSel((a) => (a.type === 'wait' ? { ...a, ticks: a.ticks + 1 } : a))}>
                      +0.5s
                    </button>
                  </>
                )}
                {selAction.type === 'until' && (
                  <>
                    <button className="chip" onClick={() => updateSel((a) => (a.type === 'until' ? { ...a, tick: Math.max(1, a.tick - 1) } : a))}>
                      −0.5s
                    </button>
                    <b>{fmtTime(selAction.tick)}</b>
                    <button className="chip" onClick={() => updateSel((a) => (a.type === 'until' ? { ...a, tick: a.tick + 1 } : a))}>
                      +0.5s
                    </button>
                    <button className="chip" onClick={() => updateSel((a) => (a.type === 'until' ? { ...a, tick: Math.max(1, Math.round(t)) } : a))}>
                      = playhead
                    </button>
                  </>
                )}
                <span className="grow" />
                <button className="chip" onClick={() => moveSel(-1)} disabled={sel === 0} title="Move earlier">
                  ◀
                </button>
                <button className="chip" onClick={() => moveSel(1)} disabled={sel === plan[role].length - 1} title="Move later">
                  ▶
                </button>
                <button className="chip danger" onClick={() => updateSel(() => null)} title="Delete">
                  🗑
                </button>
              </div>
              <div className="muted small">New orders are inserted after this one.</div>
            </div>
          )}

          <details className="brief" open={briefOpen} onToggle={(e) => setBriefOpen((e.target as HTMLDetailsElement).open)}>
            <summary>📋 Briefing</summary>
            <p>{level.briefing || 'No briefing. Improvise.'}</p>
          </details>

          <div className="log">
            <div className="log-head">Rehearsal log</div>
            {log.length === 0 && <div className="muted small">Nothing has happened yet at {fmtTime(t)}.</div>}
            {log
              .slice(-6)
              .reverse()
              .map((e, i) => (
                <div key={i} className={`log-line ${e.kind === 'alarm' ? 'bad' : ''}`}>
                  <span className="muted">{fmtTime(e.tick)}</span> {e.text}
                </div>
              ))}
          </div>
        </aside>
      </div>

      <section className="dock">
        <div className="transport">
          <button className="btn run" onClick={runHeist} disabled={running}>
            ▶ RUN THE HEIST
          </button>
          <button className="btn" onClick={togglePreview} disabled={running} title="Space">
            {playing === 'preview' ? '❚❚ Pause' : '▷ Rehearse'}
          </button>
          <button className="btn ghost" onClick={() => scrub(0)} disabled={running} title="Back to start">
            ⏮
          </button>
          <div className="speed">
            {[1, 2, 4].map((s) => (
              <button key={s} className={`chip ${speed === s ? 'on' : ''}`} onClick={() => setSpeed(s)}>
                {s}×
              </button>
            ))}
          </div>
          {running && (
            <button
              className="btn ghost"
              onClick={() => {
                setPlaying(false);
                sfx.remove();
              }}
            >
              ■ Abort
            </button>
          )}
          {shownOutcome && !running && (
            <button className={`btn ghost ${shownOutcome.kind === 'fail' ? 'danger' : 'good'}`} onClick={() => setModal(shownOutcome)}>
              {shownOutcome.kind === 'fail' ? `🚨 ${shownOutcome.title} @ ${fmtTime(shownOutcome.tick)}` : `🏁 Success @ ${fmtTime(shownOutcome.tick)}`}
            </button>
          )}
        </div>
        <Timeline
          level={level}
          plan={plan}
          res={res}
          t={t}
          roles={roles}
          role={role}
          sel={sel}
          outcome={shownOutcome}
          playing={!!playing}
          onSelect={(r, i) => !running && selectRole(r, i)}
          onScrub={scrub}
        />
      </section>

      {modal && (
        <ResultModal
          outcome={modal}
          level={level}
          attempts={attempts}
          onClose={() => setModal(null)}
          onRewind={() => {
            setModal(null);
            setT(Math.max(0, modal.tick - 2));
          }}
          onRetry={() => {
            setModal(null);
            setT(0);
          }}
          onNext={onNext}
          onBack={onBack}
          backLabel={backLabel}
          onReset={() => {
            commit(emptyPlan());
            setModal(null);
            setT(0);
          }}
        />
      )}
    </div>
  );
}

function ResultModal(p: {
  outcome: Outcome;
  level: Level;
  attempts: number;
  onClose: () => void;
  onRewind: () => void;
  onRetry: () => void;
  onNext?: () => void;
  onBack: () => void;
  backLabel: string;
  onReset: () => void;
}) {
  const o = p.outcome;
  const win = o.kind === 'success';
  const underPar = o.tick <= p.level.par;
  const fewRuns = p.attempts <= 3;
  const quips = win
    ? ['Smooth as a velvet glove.', 'Not a single alarm. The insurance company weeps.', 'They will be talking about this one for years.']
    : ['Back to the drawing board.', 'Every great crew fails in rehearsal first.', 'That is why we rehearse.'];
  const quip = quips[(o.tick + p.attempts) % quips.length];
  return (
    <div className="modal-back" onClick={p.onClose}>
      <div className={`modal ${win ? 'win' : 'lose'}`} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="stamp">{win ? 'SUCCESS' : 'BUSTED'}</div>
        <h2>{o.title}</h2>
        <p>{o.reason}</p>
        <p className="muted">
          {quip} {fmtTime(o.tick)} on the clock.
        </p>
        {win && (
          <div className="stars">
            <Star on label="Clean getaway" />
            <Star on={underPar} label={`Under par (${fmtTime(p.level.par)})`} />
            <Star on={fewRuns} label="Cracked it in ≤ 3 runs" />
          </div>
        )}
        <div className="modal-actions">
          {win ? (
            <>
              {p.onNext && (
                <button className="btn run" onClick={p.onNext}>
                  Next job →
                </button>
              )}
              <button className="btn" onClick={p.onRetry}>
                Polish the plan
              </button>
              <button className="btn ghost" onClick={p.onBack}>
                {p.backLabel}
              </button>
            </>
          ) : (
            <>
              {o.at && (
                <button className="btn run" onClick={p.onRewind}>
                  ⏪ Rewind to the moment
                </button>
              )}
              <button className="btn" onClick={p.onClose}>
                Adjust the plan
              </button>
              <button className="btn ghost danger" onClick={p.onReset}>
                Start over
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Star({ on, label }: { on: boolean; label: string }) {
  return (
    <div className={`star ${on ? 'on' : ''}`}>
      <span>★</span>
      <small>{label}</small>
    </div>
  );
}
