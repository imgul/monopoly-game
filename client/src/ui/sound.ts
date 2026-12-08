/**
 * Sound (docs/07 §13.2).
 *
 * Every sound in the game is synthesised from oscillators and noise at play time. There are no audio
 * files: nothing to download, nothing to license, nothing to ship, which is the only way a game with
 * this project's constraints can have sound at all. It also means the whole kit is ~6 kB of code
 * instead of a megabyte of mp3.
 *
 * Three rules this file obeys, and they matter more than the sounds themselves:
 *
 *  1. **Nothing plays before a user gesture.** Browsers block audio until the page has been interacted
 *     with, so the context is created lazily on the first pointer/key event.
 *  2. **Sound is never information.** Every cue has a visual equivalent; muting the game must not hide
 *     a single fact. That is why the dice are in the middle of the board and the log is complete.
 *  3. **It must be switchable, and the choice must stick.** The menu has a toggle; the choice is
 *     remembered; the OS-level "reduce motion" preference also quietens the flourish cues.
 */

export type SoundName =
  | 'dice' // the clatter of two dice on a board
  | 'dice-settle' // the last tick before they stop
  | 'hop' // one tile of token travel
  | 'land' // arriving
  | 'cash' // money in
  | 'pay' // money out
  | 'buy' // a deed acquired
  | 'build' // a house going up
  | 'card' // a card turned over
  | 'auction' // a bid
  | 'pass' // a pass, a decline
  | 'turn' // the clock moves to a new seat
  | 'win' // someone has won
  | 'error'; // an action the engine refused

interface Ctx {
  ctx: AudioContext;
  master: GainNode;
  noise: AudioBuffer;
}

let audio: Ctx | null = null;
let enabled = readPref();
let ctxUnavailable = false;

function readPref(): boolean {
  try {
    // Default on: this is a game, and the sounds are the point. It is one tap to silence.
    return localStorage.getItem('parcel.sound') !== 'off';
  } catch {
    return true;
  }
}

export function soundEnabled(): boolean {
  return enabled && !ctxUnavailable;
}

export function setSoundEnabled(on: boolean): void {
  enabled = on;
  try {
    localStorage.setItem('parcel.sound', on ? 'on' : 'off');
  } catch {
    /* private mode: the preference simply does not persist */
  }
  if (!on) audio?.ctx.suspend().catch(() => {});
  else audio?.ctx.resume().catch(() => {});
}

/**
 * Create or resume the audio context. Safe to call on every gesture: it is a no-op after the first.
 * Returns null in environments without Web Audio (jsdom, old browsers), and *stays* null so the rest
 * of the module can be a cheap check.
 */
export function unlockAudio(): void {
  if (ctxUnavailable || !enabled) return;
  if (audio) {
    if (audio.ctx.state === 'suspended') audio.ctx.resume().catch(() => {});
    return;
  }
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) {
    ctxUnavailable = true;
    return;
  }
  try {
    const ctx = new Ctor();
    const master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);

    // One second of white noise, reused by every percussive cue. Cheaper than generating per hit.
    const noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate), ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    audio = { ctx, master, noise };
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  } catch {
    ctxUnavailable = true;
  }
}

// ---------------------------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------------------------

function tone(c: Ctx, opts: {
  type: OscillatorType;
  freq: number;
  /** slide to this frequency over the note, for a "plink" or a "thud" */
  to?: number;
  dur: number;
  gain: number;
  at?: number;
  attack?: number;
}): void {
  const t0 = c.ctx.currentTime + (opts.at ?? 0);
  const osc = c.ctx.createOscillator();
  const g = c.ctx.createGain();
  osc.type = opts.type;
  osc.frequency.setValueAtTime(opts.freq, t0);
  if (opts.to !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(1, opts.to), t0 + opts.dur);

  const attack = opts.attack ?? 0.004;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, opts.gain), t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + opts.dur);

  osc.connect(g).connect(c.master);
  osc.start(t0);
  osc.stop(t0 + opts.dur + 0.02);
}

function noiseBurst(c: Ctx, opts: {
  dur: number;
  gain: number;
  at?: number;
  /** lowpass cutoff: high = a click, low = a thud */
  hz: number;
  type?: BiquadFilterType;
  q?: number;
}): void {
  const t0 = c.ctx.currentTime + (opts.at ?? 0);
  const src = c.ctx.createBufferSource();
  src.buffer = c.noise;
  src.playbackRate.value = 0.8 + Math.random() * 0.4;

  const filter = c.ctx.createBiquadFilter();
  filter.type = opts.type ?? 'lowpass';
  filter.frequency.setValueAtTime(opts.hz, t0);
  filter.Q.value = opts.q ?? 0.8;

  const g = c.ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, opts.gain), t0 + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + opts.dur);

  src.connect(filter).connect(g).connect(c.master);
  src.start(t0);
  src.stop(t0 + opts.dur + 0.02);
}

/** A short arpeggio, for the two moments that deserve one. */
function arpeggio(c: Ctx, notes: number[], step: number, gain: number): void {
  notes.forEach((f, i) => tone(c, { type: 'triangle', freq: f, dur: step * 1.6, gain, at: i * step }));
}

// ---------------------------------------------------------------------------------------------
// The kit
// ---------------------------------------------------------------------------------------------

const KIT: Record<SoundName, (c: Ctx) => void> = {
  // Two dice on cardboard: a scatter of dry clicks, deliberately irregular so it never sounds like
  // one sample retriggered. This is the sound the whole game hangs on.
  dice: (c) => {
    noiseBurst(c, { dur: 0.05, gain: 0.22, hz: 3200, type: 'bandpass', q: 1.2 });
    noiseBurst(c, { dur: 0.04, gain: 0.16, hz: 2600, type: 'bandpass', q: 1.2, at: 0.07 });
    noiseBurst(c, { dur: 0.045, gain: 0.14, hz: 3400, type: 'bandpass', q: 1.2, at: 0.13 });
    noiseBurst(c, { dur: 0.05, gain: 0.12, hz: 2400, type: 'bandpass', q: 1.2, at: 0.21 });
    noiseBurst(c, { dur: 0.04, gain: 0.1, hz: 3000, type: 'bandpass', q: 1.2, at: 0.29 });
  },
  // The final tick: a firmer knock on the table, with a little body under it.
  'dice-settle': (c) => {
    noiseBurst(c, { dur: 0.06, gain: 0.28, hz: 1800, type: 'lowpass' });
    tone(c, { type: 'sine', freq: 180, to: 90, dur: 0.1, gain: 0.16 });
  },
  // A token hop: a soft wooden tick, pitched up a little so it reads as small and light.
  hop: (c) => {
    tone(c, { type: 'sine', freq: 520 + Math.random() * 60, to: 300, dur: 0.06, gain: 0.05 });
  },
  // Landing: the hop plus a low thump, so arrival is unmistakable.
  land: (c) => {
    tone(c, { type: 'sine', freq: 220, to: 110, dur: 0.16, gain: 0.18 });
    noiseBurst(c, { dur: 0.07, gain: 0.1, hz: 900 });
  },
  // Money in: two quick bright notes, the second higher. The classic "coin" interval.
  cash: (c) => {
    tone(c, { type: 'triangle', freq: 988, dur: 0.07, gain: 0.14 });
    tone(c, { type: 'triangle', freq: 1319, dur: 0.12, gain: 0.12, at: 0.06 });
  },
  // Money out: the same interval, falling, and duller.
  pay: (c) => {
    tone(c, { type: 'triangle', freq: 660, dur: 0.08, gain: 0.12 });
    tone(c, { type: 'triangle', freq: 440, dur: 0.16, gain: 0.11, at: 0.07 });
  },
  // A deed: a papery snap and a confirming third.
  buy: (c) => {
    noiseBurst(c, { dur: 0.05, gain: 0.1, hz: 4000, type: 'highpass' });
    tone(c, { type: 'triangle', freq: 587, dur: 0.1, gain: 0.12 });
    tone(c, { type: 'triangle', freq: 784, dur: 0.16, gain: 0.1, at: 0.08 });
  },
  // A house going up: two wooden knocks.
  build: (c) => {
    tone(c, { type: 'square', freq: 300, to: 200, dur: 0.05, gain: 0.07 });
    tone(c, { type: 'square', freq: 280, to: 190, dur: 0.05, gain: 0.06, at: 0.09 });
  },
  // A card turning over: a short filtered sweep.
  card: (c) => {
    noiseBurst(c, { dur: 0.14, gain: 0.12, hz: 1200, type: 'bandpass', q: 0.7 });
  },
  // A bid: one confident mid note, rising slightly. It has to sit under a human voice.
  auction: (c) => {
    tone(c, { type: 'triangle', freq: 523, to: 622, dur: 0.1, gain: 0.11 });
  },
  // A pass: a soft, low, slightly falling note. Not a failure sound — a "not for me".
  pass: (c) => {
    tone(c, { type: 'sine', freq: 392, to: 330, dur: 0.12, gain: 0.08 });
  },
  // The clock moving: barely there, but it makes a bot's turn feel like a turn.
  turn: (c) => {
    tone(c, { type: 'sine', freq: 660, dur: 0.05, gain: 0.045 });
  },
  win: (c) => {
    arpeggio(c, [523, 659, 784, 1047], 0.11, 0.12);
    tone(c, { type: 'triangle', freq: 1568, dur: 0.5, gain: 0.07, at: 0.44 });
  },
  error: (c) => {
    tone(c, { type: 'square', freq: 220, to: 165, dur: 0.09, gain: 0.06 });
  },
};

/**
 * Play one cue. Silently does nothing when muted or unsupported.
 *
 * If the context is suspended — the first tap of a session, or a backgrounded tab — the cue is
 * *resumed and retried* rather than dropped. Dropping was a real bug: `resume()` is asynchronous, so
 * the first sound after a gesture was always lost, which is why tying cues to the first click made the
 * game feel silent.
 */
export function play(name: SoundName, opts: { quiet?: boolean } = {}): void {
  if (!soundEnabled()) return;
  if (!audio) {
    unlockAudio();
    if (!audio) return;
  }
  if (opts.quiet) return;
  const fire = () => {
    try {
      KIT[name](audio!);
    } catch {
      // A failed cue must never break a turn.
    }
  };
  if (audio.ctx.state === 'running') {
    fire();
    return;
  }
  void audio.ctx.resume().then(fire).catch(() => {});
}

/**
 * The dice clatter, spread across a tumble of `ms`. Returns nothing: it is fire-and-forget, and the
 * caller does not wait for sound.
 */
export function playDice(ms: number): void {
  if (!soundEnabled() || !audio) return;
  const cues = Math.max(3, Math.min(8, Math.round(ms / 70)));
  for (let i = 0; i < cues; i++) {
    // Accelerating then settling: the gaps shrink as the dice lose energy.
    const at = (i / cues) ** 0.7 * (ms / 1000);
    window.setTimeout(() => play('dice'), at * 1000);
  }
  window.setTimeout(() => play('dice-settle'), Math.max(0, ms - 30));
}
