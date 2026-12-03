import type { Level, Plan } from './types';
import { emptyPlan } from './types';

export interface Progress {
  stars: number;
  best: number | null;
  attempts: number;
}

const read = <T>(k: string, fallback: T): T => {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
};
const write = (k: string, v: unknown) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* storage full or blocked: the game still works, it just forgets */
  }
};

export const loadProgress = (): Record<string, Progress> => read('hr.progress', {});
export const saveProgress = (p: Record<string, Progress>) => write('hr.progress', p);

export const loadPlan = (levelId: string): Plan => ({ ...emptyPlan(), ...read<Partial<Plan>>(`hr.plan.${levelId}`, {}) });
export const savePlan = (levelId: string, plan: Plan) => write(`hr.plan.${levelId}`, plan);

export const loadCustomLevels = (): Level[] => read('hr.custom', []);
export const saveCustomLevels = (l: Level[]) => write('hr.custom', l);

export const loadMuted = () => read('hr.muted', false);
export const saveMuted = (m: boolean) => write('hr.muted', m);

/* ------------------------------------------------------ share links (URL hash) */

const toB64 = (s: string) => {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromB64 = (s: string) => {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
};

export function levelToHash(level: Level) {
  return `#level=${toB64(JSON.stringify({ ...level, custom: true }))}`;
}

export function levelFromHash(hash: string): Level | null {
  const m = hash.match(/level=([A-Za-z0-9_-]+)/);
  if (!m) return null;
  try {
    const lvl = JSON.parse(fromB64(m[1])) as Level;
    return isLevel(lvl) ? lvl : null;
  } catch {
    return null;
  }
}

export function isLevel(x: unknown): x is Level {
  const l = x as Level;
  return (
    !!l &&
    typeof l.width === 'number' &&
    typeof l.height === 'number' &&
    Array.isArray(l.tiles) &&
    Array.isArray(l.crew) &&
    Array.isArray(l.guards) &&
    Array.isArray(l.loot) &&
    l.width > 2 &&
    l.height > 2 &&
    l.width <= 40 &&
    l.height <= 30
  );
}
