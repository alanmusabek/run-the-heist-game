import { useEffect, useMemo, useRef, useState } from 'react';
import type { Level } from '../game/types';
import { emptyPlan } from '../game/types';
import { fmtTime, simulate } from '../game/sim';
import { CHANNEL_COLOR, CREW_COLOR, CREW_EMOJI, drawScene } from '../game/render';
import { SKILLS } from '../game/plan';
import { CAMPAIGN } from '../game/levels';
import { levelToHash, loadCustomLevels, loadProgress, saveCustomLevels } from '../game/storage';
import { sfx } from '../game/audio';
import MapCanvas from './MapCanvas';

/* ----------------------------------------------------------------- Menu */

export function Menu(p: { onPlay: () => void; onEditor: () => void; onHowTo: () => void }) {
  const bg = CAMPAIGN[CAMPAIGN.length - 1];
  const res = useMemo(() => simulate(bg, emptyPlan()), [bg]);
  const [t, setT] = useState(0);
  useEffect(() => {
    let raf = 0;
    const start = performance.now();
    const loop = (now: number) => {
      setT((((now - start) / 1000) * 3) % 128);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  const done = Object.values(loadProgress()).filter((x) => x.stars > 0).length;
  return (
    <div className="menu">
      <div className="menu-bg" aria-hidden>
        <MapCanvas level={bg} res={res} t={t} maxHeight={900} maxTile={90} />
      </div>
      <div className="menu-card">
        <div className="eyebrow">A timeline stealth-planning game</div>
        <h1 className="logo">
          HEIST
          <br />
          <span>REHEARSAL</span>
        </h1>
        <p className="tagline">Plan every second. Scrub through time. Press run and pray.</p>
        <div className="menu-buttons">
          <button
            className="btn run big"
            onClick={() => {
              sfx.go();
              p.onPlay();
            }}
          >
            {done ? `Continue the jobs (${done}/${CAMPAIGN.length})` : 'Start the first job'}
          </button>
          <button className="btn big" onClick={p.onEditor}>
            📐 Blueprint editor
          </button>
          <button className="btn ghost big" onClick={p.onHowTo}>
            📖 How it works
          </button>
        </div>
        <div className="crew-strip">
          {(['fox', 'byte', 'brick'] as const).map((r) => (
            <div key={r} className="crew-mini" style={{ ['--crew' as string]: CREW_COLOR[r] }}>
              <span>{CREW_EMOJI[r]}</span>
              <b>{r === 'fox' ? 'Fox' : r === 'byte' ? 'Byte' : 'Brick'}</b>
              <small>{SKILLS[r].title}</small>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ----------------------------------------------------------- Thumbnail */

function Thumb({ level }: { level: Level }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const tile = Math.floor(Math.min(260 / level.width, 150 / level.height));
    cv.width = level.width * tile;
    cv.height = level.height * tile;
    const ctx = cv.getContext('2d')!;
    try {
      drawScene(ctx, { level, res: simulate(level, emptyPlan()), t: 0, tile, now: 0, showRoutes: true });
    } catch {
      /* ignore broken custom levels */
    }
  }, [level]);
  return <canvas ref={ref} className="thumb" />;
}

/* ---------------------------------------------------------- Level select */

export function LevelSelect(p: { onPick: (l: Level, next?: Level) => void; onBack: () => void; onEdit: (l?: Level) => void }) {
  const progress = loadProgress();
  const [custom, setCustom] = useState(loadCustomLevels);
  const [copied, setCopied] = useState<string | null>(null);
  const total = CAMPAIGN.reduce((s, l) => s + (progress[l.id]?.stars ?? 0), 0);

  const share = async (l: Level) => {
    const url = `${location.origin}${location.pathname}${levelToHash(l)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(l.id);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      window.prompt('Copy this link:', url);
    }
  };

  return (
    <div className="levels">
      <header className="topbar">
        <button className="btn ghost" onClick={p.onBack}>
          ← Menu
        </button>
        <div className="title-block">
          <h1>The Jobs</h1>
          <span className="muted">
            ★ {total} / {CAMPAIGN.length * 3}
          </span>
        </div>
        <span />
      </header>
      <div className="level-grid">
        {CAMPAIGN.map((l, i) => {
          const pr = progress[l.id];
          const unlocked = i === 0 || (progress[CAMPAIGN[i - 1].id]?.stars ?? 0) > 0;
          return (
            <button
              key={l.id}
              className={`level-card ${unlocked ? '' : 'locked'}`}
              disabled={!unlocked}
              onClick={() => {
                sfx.click();
                p.onPick(l, CAMPAIGN[i + 1]);
              }}
            >
              <Thumb level={l} />
              <div className="lc-body">
                <b>{l.name}</b>
                <div className="lc-meta">
                  <span className="stars-small">
                    {[0, 1, 2].map((k) => (
                      <span key={k} className={k < (pr?.stars ?? 0) ? 'on' : ''}>
                        ★
                      </span>
                    ))}
                  </span>
                  <span className="muted">{pr?.best != null ? `best ${fmtTime(pr.best)}` : unlocked ? `par ${fmtTime(l.par)}` : '🔒 locked'}</span>
                </div>
                <div className="lc-crew">
                  {l.crew.map((c) => (
                    <span key={c.role} title={c.role}>
                      {CREW_EMOJI[c.role]}
                    </span>
                  ))}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      <h2 className="section-title">Your blueprints</h2>
      <div className="level-grid">
        <button className="level-card new" onClick={() => p.onEdit()}>
          <div className="plus">＋</div>
          <b>Design a new job</b>
          <span className="muted small">Walls, guards, cameras, lasers. Then share the link.</span>
        </button>
        {custom.map((l) => (
          <div key={l.id} className="level-card custom">
            <Thumb level={l} />
            <div className="lc-body">
              <b>{l.name}</b>
              <div className="insp-row wrap">
                <button className="chip" onClick={() => p.onPick(l)}>
                  ▶ Play
                </button>
                <button className="chip" onClick={() => p.onEdit(l)}>
                  ✎ Edit
                </button>
                <button className="chip" onClick={() => share(l)}>
                  {copied === l.id ? '✓ Copied' : '🔗 Share'}
                </button>
                <button
                  className="chip danger"
                  onClick={() => {
                    if (!confirm(`Delete “${l.name}”?`)) return;
                    const next = custom.filter((x) => x.id !== l.id);
                    saveCustomLevels(next);
                    setCustom(next);
                  }}
                >
                  🗑
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- How to */

export function HowTo(p: { onBack: () => void; onPlay: () => void }) {
  return (
    <div className="howto">
      <header className="topbar">
        <button className="btn ghost" onClick={p.onBack}>
          ← Menu
        </button>
        <div className="title-block">
          <h1>How it works</h1>
          <span className="muted">Everything is deterministic. Same plan, same result, every time.</span>
        </div>
        <span />
      </header>
      <div className="howto-grid">
        <section className="card">
          <h3>1 · Plan</h3>
          <p>
            Pick a crew member, then <b>click the map</b> to queue orders: floor tiles mean <i>move</i>, objects mean
            <i> interact</i>. Every order appears as a block on that crew member's timeline track.
          </p>
          <p>
            <b>⏸ Wait</b> adds a pause. <b>⏱ Hold until</b> makes them wait for the exact moment under the playhead. That's how
            you sync the crew.
          </p>
        </section>
        <section className="card">
          <h3>2 · Rehearse</h3>
          <p>
            Drag the <b>playhead</b> across the timeline to see where every guard, camera and laser will be at that moment.
            Vision cones show the exact tiles that are watched. Dashed lines show your crew's planned routes.
          </p>
        </section>
        <section className="card">
          <h3>3 · Run</h3>
          <p>
            Hit <b>RUN THE HEIST</b> and watch it play out. If anyone is seen, steps on a live laser, or the plan ends with
            someone inside, you're busted. Rewind to the moment, tweak, and run again.
          </p>
        </section>
        <section className="card crew">
          <h3>The crew</h3>
          {(['fox', 'byte', 'brick'] as const).map((r) => (
            <div key={r} className="crew-line" style={{ ['--crew' as string]: CREW_COLOR[r] }}>
              <span className="avatar">{CREW_EMOJI[r]}</span>
              <div>
                <b>{r === 'fox' ? 'Fox' : r === 'byte' ? 'Byte' : 'Brick'}</b> <span className="muted">· {SKILLS[r].title}</span>
                <div>{SKILLS[r].can}</div>
              </div>
            </div>
          ))}
          <p className="muted small">Anyone can grab cash. Everyone must finish on an EXIT tile.</p>
        </section>
        <section className="card">
          <h3>The building</h3>
          <ul className="legend">
            <li>
              <i className="sw" style={{ background: 'rgba(255,200,87,.45)' }} /> Guards see a 90° cone and walk their patrol forever.
            </li>
            <li>
              <i className="sw" style={{ background: 'rgba(255,92,138,.45)' }} /> Cameras sweep back and forth.
            </li>
            <li>
              <i className="sw" style={{ background: '#ff3355' }} /> Lasers pulse on and off. Only cross on the dark beats.
            </li>
            <li>
              <i className="sw" style={{ background: '#8a5a2b' }} /> Locked doors block sight until Fox picks them.
            </li>
            <li>
              <i className="sw" style={{ background: CHANNEL_COLOR.A }} /> Terminals take a channel offline for a while:
              its cameras go dark, its e-doors open, its lasers stop.
            </li>
            <li>
              <i className="sw" style={{ background: '#7d6a45' }} /> Knocked-out guards are evidence. If anyone sees the body, alarm.
            </li>
          </ul>
        </section>
        <section className="card">
          <h3>Shortcuts</h3>
          <ul className="keys">
            <li>
              <kbd>Space</kbd> rehearse / pause
            </li>
            <li>
              <kbd>Enter</kbd> run the heist
            </li>
            <li>
              <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> select crew
            </li>
            <li>
              <kbd>W</kbd> wait · <kbd>H</kbd> hold until playhead
            </li>
            <li>
              <kbd>←</kbd> <kbd>→</kbd> step time (<kbd>Shift</kbd> ×10)
            </li>
            <li>
              <kbd>Del</kbd> remove order · <kbd>Ctrl</kbd>+<kbd>Z</kbd> undo
            </li>
          </ul>
        </section>
      </div>
      <div className="center">
        <button className="btn run big" onClick={p.onPlay}>
          Got it, show me the jobs →
        </button>
      </div>
    </div>
  );
}
