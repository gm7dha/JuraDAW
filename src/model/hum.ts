/**
 * Hum it: a recording of someone humming, singing or whistling a tune — one note at a time — turned into notes.
 *
 * The pitch is found every hundredth of a second with the YIN method (de Cheveigné & Kawahara, 2002): how well the
 * sound matches itself shifted by each possible period, the best match being the pitch. Steady stretches become notes;
 * a gap, or the pitch settling somewhere new, starts the next one. Notes are then placed on the beat grid, and, when the
 * song has a key, a note that's just off the key is pulled into it. Pure: samples in, notes out.
 */
import { pitchInKey } from "./songParts";
import type { SongKey } from "./types";

/** The pitch is looked for at about this many samples a second (the recording is thinned to it first). */
const WORK_RATE = 11025;
/** How far apart the looks are, in seconds. */
const HOP_SECONDS = 0.01;
/** How much sound each look takes in, in samples at WORK_RATE (≈ 46 ms: enough for two periods of a low voice). */
const WINDOW = 512;
/** The lowest and highest pitches looked for, in Hz (a low hum to a high whistle). */
const LOWEST_HZ = 65;
const HIGHEST_HZ = 1600;
/** YIN's threshold: how good a match must be to count as a pitch (lower = stricter). */
const MATCH = 0.15;
/** A note shorter than this (seconds) is a slip of the voice, not a note. */
const SHORTEST_NOTE = 0.08;
/** How far (in semitones) the voice must move, and for how many looks, before it's a new note. */
const MOVE_SEMITONES = 0.7;
const MOVE_LOOKS = 5;
/** While a note is younger than this many looks its middle isn't known yet (it may have caught only the top of a vibrato), so it takes a bigger move. */
const YOUNG_LOOKS = 12;
const YOUNG_MOVE_SEMITONES = 1.2;
/** A gap of this many looks without a pitch ends a note. */
const GAP_LOOKS = 3;
/** The longest recording looked at, in seconds. */
export const MOST_HUM_SECONDS = 180;

/** One look at the sound: when, how loud, and the pitch as a MIDI number with fractions (null = no clear pitch). */
export interface PitchLook {
  seconds: number;
  level: number;
  pitch: number | null;
}

/** A note found in the recording, in seconds from its start. */
export interface HeardNote {
  start: number;
  end: number;
  /** The MIDI note, whole. */
  pitch: number;
  /** The pitch as sung, with its fraction (which way it leans). */
  exact: number;
  /** How loud it was sung, 0–1 against the loudest note. */
  loudness: number;
}

/** The recording thinned to about WORK_RATE (averaging each run of samples, which also takes off the hiss above it). */
function thinned(samples: Float32Array, sampleRate: number): { data: Float32Array; rate: number } {
  const step = Math.max(1, Math.round(sampleRate / WORK_RATE));
  const length = Math.floor(Math.min(samples.length, sampleRate * MOST_HUM_SECONDS) / step);
  const data = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    let sum = 0;
    for (let k = 0; k < step; k++) sum += samples[i * step + k];
    data[i] = sum / step;
  }
  return { data, rate: sampleRate / step };
}

/** The pitch every HOP_SECONDS through a recording (mono samples). */
export function pitchLooks(samples: Float32Array, sampleRate: number): PitchLook[] {
  const { data, rate } = thinned(samples, sampleRate);
  const hop = Math.max(1, Math.round(rate * HOP_SECONDS));
  const shortest = Math.max(2, Math.floor(rate / HIGHEST_HZ));
  const longest = Math.min(WINDOW - 1, Math.ceil(rate / LOWEST_HZ));
  const diff = new Float32Array(longest + 1);
  const looks: PitchLook[] = [];
  for (let at = 0; at + WINDOW + longest <= data.length; at += hop) {
    let energy = 0;
    for (let i = 0; i < WINDOW; i++) energy += data[at + i] * data[at + i];
    const level = Math.sqrt(energy / WINDOW);
    const seconds = (at + WINDOW / 2) / rate;
    if (level < 1e-4) {
      looks.push({ seconds, level, pitch: null });
      continue;
    }
    // How unlike itself the sound is, shifted by each period, compared with the average so far (YIN steps 2–3).
    let running = 0;
    diff[0] = 1;
    let best = -1;
    for (let tau = 1; tau <= longest; tau++) {
      let d = 0;
      for (let i = 0; i < WINDOW; i++) {
        const delta = data[at + i] - data[at + i + tau];
        d += delta * delta;
      }
      running += d;
      diff[tau] = running > 0 ? (d * tau) / running : 1;
    }
    // The first period that matches well enough, taken down to the bottom of its dip (step 4).
    for (let tau = shortest; tau <= longest; tau++) {
      if (diff[tau] < MATCH) {
        while (tau + 1 <= longest && diff[tau + 1] < diff[tau]) tau++;
        best = tau;
        break;
      }
    }
    if (best < 0) {
      looks.push({ seconds, level, pitch: null });
      continue;
    }
    // Between samples: the bottom of the curve through the dip and its neighbours (step 5).
    let period = best;
    if (best > 1 && best < longest) {
      const a = diff[best - 1];
      const b = diff[best];
      const c = diff[best + 1];
      const bend = a + c - 2 * b;
      if (bend > 0) period = best + (a - c) / (2 * bend);
    }
    const hz = rate / period;
    looks.push({ seconds, level, pitch: 69 + 12 * Math.log2(hz / 440) });
  }
  return looks;
}

const median = (values: readonly number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/** The looks grouped into notes: steady stretches of pitch, split at gaps, where the pitch moves on, and quiet bits. */
export function heardNotes(looks: readonly PitchLook[]): HeardNote[] {
  // Quiet looks (breath, room noise) don't count, against how loud the singing is.
  const levels = looks.filter((l) => l.pitch !== null).map((l) => l.level).sort((a, b) => a - b);
  if (!levels.length) return [];
  const loud = levels[Math.floor(levels.length * 0.9)];
  const quiet = Math.max(0.003, loud * 0.12);
  const hop = looks.length > 1 ? looks[1].seconds - looks[0].seconds : HOP_SECONDS;

  const raw: { start: number; end: number; pitches: number[]; levels: number[] }[] = [];
  let current: (typeof raw)[number] | null = null;
  let gap = 0;
  let moved: number[] = [];
  const finish = () => {
    if (current && current.end - current.start >= SHORTEST_NOTE) raw.push(current);
    current = null;
    moved = [];
  };
  for (const look of looks) {
    const voiced = look.pitch !== null && look.level >= quiet;
    if (!voiced) {
      gap++;
      if (gap >= GAP_LOOKS) finish();
      continue;
    }
    gap = 0;
    const pitch = look.pitch as number;
    if (!current) {
      current = { start: look.seconds - hop / 2, end: look.seconds + hop / 2, pitches: [pitch], levels: [look.level] };
      continue;
    }
    const settled = median(current.pitches);
    if (Math.abs(pitch - settled) > (current.pitches.length < YOUNG_LOOKS ? YOUNG_MOVE_SEMITONES : MOVE_SEMITONES)) {
      moved.push(pitch);
      // Only the last few count: a look caught mid-slide between two notes is left behind.
      if (moved.length > MOVE_LOOKS) moved.shift();
      // Moved for long enough, and steadily: the next note started where the move began.
      if (moved.length >= MOVE_LOOKS && Math.max(...moved) - Math.min(...moved) < 1.2) {
        const startsAt = look.seconds - hop * (moved.length - 0.5);
        const pitches = moved;
        current.end = startsAt;
        finish();
        current = { start: startsAt, end: look.seconds + hop / 2, pitches, levels: [look.level] };
      }
      continue;
    }
    // A wobble that came back is part of the note.
    if (moved.length) current.pitches.push(...moved);
    moved = [];
    current.pitches.push(pitch);
    current.levels.push(look.level);
    current.end = look.seconds + hop / 2;
  }
  finish();

  const loudest = Math.max(...raw.map((n) => median(n.levels)), 1e-9);
  return raw.map((n) => ({ start: Math.max(0, n.start), end: n.end, pitch: Math.round(median(n.pitches)), exact: median(n.pitches), loudness: Math.min(1, median(n.levels) / loudest) }));
}

/** A whole pitch moved into the key when it's a semitone out (the voice landing just off the note). */
export function intoKey(pitch: number, exact: number, key: SongKey | undefined): number {
  if (!key || pitchInKey(pitch, key)) return pitch;
  const down = pitch - 1;
  const up = pitch + 1;
  const downOk = pitchInKey(down, key);
  const upOk = pitchInKey(up, key);
  if (downOk && upOk) return exact < pitch ? down : up;
  return downOk ? down : upOk ? up : pitch;
}

/** A note ready for the song: in beats from the clip's start. */
export interface HummedNote {
  pitch: number;
  start: number;
  length: number;
  velocity: number;
}

/**
 * The notes heard, as notes for a clip: times in beats at the song's tempo, starts and ends on the nearest `step`
 * (a quarter beat by default), never overlapping, pulled into the key if there is one, the loudest at strength 110.
 */
export function hummedNotes(heard: readonly HeardNote[], bpm: number, options: { key?: SongKey; step?: number } = {}): HummedNote[] {
  const step = options.step ?? 0.25;
  const beats = (seconds: number) => (seconds * bpm) / 60;
  const onGrid = (b: number) => Math.round(b / step) * step;
  const out: HummedNote[] = [];
  for (const n of heard) {
    const start = onGrid(beats(n.start));
    const end = Math.max(start + step, onGrid(beats(n.end)));
    const previous = out[out.length - 1];
    if (previous && previous.start + previous.length > start) {
      // Two notes landing on the same step: the longer one stays.
      if (start <= previous.start) {
        if (end - start > previous.length) out.pop();
        else continue;
      } else previous.length = start - previous.start;
    }
    out.push({ pitch: intoKey(n.pitch, n.exact, options.key), start, length: end - start, velocity: Math.round(60 + 50 * n.loudness) });
  }
  return out;
}

/** A recording's channels mixed to one. */
export function monoOf(channels: readonly Float32Array[]): Float32Array {
  if (channels.length === 1) return channels[0];
  const out = new Float32Array(channels[0]?.length ?? 0);
  for (const c of channels) for (let i = 0; i < out.length; i++) out[i] += c[i] / channels.length;
  return out;
}
