/** Tiny Web Audio synth: no sound files needed. */
let ctx: AudioContext | null = null;
let muted = false;

export const setMuted = (m: boolean) => {
  muted = m;
};

function ac() {
  if (muted) return null;
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

function tone(freq: number, dur: number, type: OscillatorType = 'square', vol = 0.06, delay = 0, slideTo?: number) {
  const c = ac();
  if (!c) return;
  const t0 = c.currentTime + delay;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(c.destination);
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}

export const sfx = {
  click: () => tone(880, 0.05, 'square', 0.03),
  place: () => {
    tone(520, 0.06, 'triangle', 0.08);
    tone(780, 0.08, 'triangle', 0.06, 0.05);
  },
  remove: () => tone(300, 0.1, 'triangle', 0.07, 0, 180),
  deny: () => {
    tone(160, 0.12, 'sawtooth', 0.05);
    tone(120, 0.14, 'sawtooth', 0.05, 0.08);
  },
  go: () => {
    tone(392, 0.09, 'square', 0.05);
    tone(523, 0.09, 'square', 0.05, 0.09);
    tone(784, 0.16, 'square', 0.05, 0.18);
  },
  event: () => tone(1046, 0.07, 'sine', 0.06),
  alarm: () => {
    for (let i = 0; i < 4; i++) tone(620, 0.22, 'sawtooth', 0.06, i * 0.24, 980);
  },
  win: () => {
    [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, 0.18, 'triangle', 0.08, i * 0.09));
  },
};
