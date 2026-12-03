import { useEffect, useState } from 'react';
import type { Level } from './game/types';
import { levelFromHash, loadMuted, saveMuted } from './game/storage';
import { setMuted } from './game/audio';
import Planner from './components/Planner';
import Editor, { blankLevel } from './components/Editor';
import { HowTo, LevelSelect, Menu } from './components/Screens';
import { CAMPAIGN } from './game/levels';

type Screen =
  | { name: 'menu' }
  | { name: 'levels' }
  | { name: 'howto' }
  | { name: 'play'; level: Level; from: 'levels' | 'editor' | 'shared'; next?: Level }
  | { name: 'editor'; level: Level };

export default function App() {
  const [screen, setScreen] = useState<Screen>(() => {
    const shared = levelFromHash(location.hash);
    return shared ? { name: 'play', level: shared, from: 'shared' } : { name: 'menu' };
  });
  const [muted, setMute] = useState(loadMuted);

  useEffect(() => {
    setMuted(muted);
    saveMuted(muted);
  }, [muted]);

  useEffect(() => {
    window.scrollTo(0, 0);
    if (screen.name !== 'play' || screen.from !== 'shared') {
      if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    }
  }, [screen]);

  const playLevel = (level: Level, next?: Level) => setScreen({ name: 'play', level, from: 'levels', next });

  let body;
  switch (screen.name) {
    case 'menu':
      body = <Menu onPlay={() => setScreen({ name: 'levels' })} onEditor={() => setScreen({ name: 'editor', level: blankLevel() })} onHowTo={() => setScreen({ name: 'howto' })} />;
      break;
    case 'howto':
      body = <HowTo onBack={() => setScreen({ name: 'menu' })} onPlay={() => setScreen({ name: 'levels' })} />;
      break;
    case 'levels':
      body = <LevelSelect onBack={() => setScreen({ name: 'menu' })} onPick={playLevel} onEdit={(l) => setScreen({ name: 'editor', level: l ?? blankLevel() })} />;
      break;
    case 'editor':
      body = (
        <Editor
          key={screen.level.id}
          initial={screen.level}
          onBack={() => setScreen({ name: 'menu' })}
          onPlaytest={(level) => setScreen({ name: 'play', level, from: 'editor' })}
        />
      );
      break;
    case 'play': {
      const { level, from, next } = screen;
      const idx = CAMPAIGN.findIndex((l) => l.id === level.id);
      body = (
        <Planner
          key={level.id + JSON.stringify(level).length}
          level={level}
          backLabel={from === 'editor' ? 'Editor' : from === 'shared' ? 'Menu' : 'Jobs'}
          onBack={() => setScreen(from === 'editor' ? { name: 'editor', level } : from === 'shared' ? { name: 'menu' } : { name: 'levels' })}
          onNext={next ? () => playLevel(next, CAMPAIGN[idx + 2]) : undefined}
        />
      );
      break;
    }
  }

  return (
    <>
      {body}
      <button className="mute" onClick={() => setMute((m) => !m)} aria-label={muted ? 'Unmute' : 'Mute'} title={muted ? 'Sound off' : 'Sound on'}>
        {muted ? '🔇' : '🔊'}
      </button>
    </>
  );
}
