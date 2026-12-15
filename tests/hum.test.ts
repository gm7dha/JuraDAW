/** Hum it (src/model/hum.ts): a sung or hummed tune found in a recording. */
import { describe, expect, it } from "vitest";
import { heardNotes, hummedNotes, intoKey, monoOf, pitchLooks } from "../src/model/hum";

const RATE = 44100;
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** A voice-like tone (a few harmonics, a little vibrato and breath) for each [pitch, seconds] — null pitch = a rest. */
function sung(parts: [number | null, number][], options: { level?: number; vibrato?: number; noise?: number } = {}): Float32Array {
  const total = parts.reduce((s, [, d]) => s + d, 0);
  const out = new Float32Array(Math.ceil(total * RATE));
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  let i = 0;
  let phase = 0;
  for (const [pitch, seconds] of parts) {
    const n = Math.floor(seconds * RATE);
    for (let k = 0; k < n; k++, i++) {
      const t = i / RATE;
      const edge = Math.min(1, k / (0.02 * RATE), (n - k) / (0.02 * RATE));
      let v = 0;
      if (pitch !== null) {
        const f = hz(pitch) * 2 ** (((options.vibrato ?? 0.3) * Math.sin(2 * Math.PI * 5.5 * t)) / 12);
        phase += (2 * Math.PI * f) / RATE;
        v = (Math.sin(phase) + 0.5 * Math.sin(2 * phase) + 0.25 * Math.sin(3 * phase)) * 0.3 * (options.level ?? 1) * edge;
      }
      out[i] = v + (options.noise ?? 0.003) * random();
    }
  }
  return out;
}

const tune = (samples: Float32Array) => heardNotes(pitchLooks(samples, RATE));

describe("hum it", () => {
  it("hears each note of a sung tune, with rests between", () => {
    const notes = tune(sung([[60, 0.4], [null, 0.1], [64, 0.4], [null, 0.1], [67, 0.6], [null, 0.2], [55, 0.5]]));
    expect(notes.map((n) => n.pitch)).toEqual([60, 64, 67, 55]);
    expect(Math.abs(notes[0].start - 0) < 0.06).toBe(true);
    expect(Math.abs(notes[2].start - 1.0) < 0.06 && Math.abs(notes[2].end - 1.6) < 0.06).toBe(true);
  });

  it("hears notes sung smoothly one into the next, low hums and high whistles", () => {
    expect(tune(sung([[57, 0.4], [59, 0.4], [60, 0.4], [62, 0.5]])).map((n) => n.pitch)).toEqual([57, 59, 60, 62]);
    expect(tune(sung([[43, 0.5], [null, 0.1], [45, 0.5]])).map((n) => n.pitch)).toEqual([43, 45]);
    expect(tune(sung([[84, 0.4], [null, 0.1], [86, 0.4]], { vibrato: 0.1 })).map((n) => n.pitch)).toEqual([84, 86]);
  });

  it("doesn't count vibrato, quiet breath or a slip of the voice as notes", () => {
    expect(tune(sung([[62, 1.2]], { vibrato: 0.6 })).map((n) => n.pitch)).toEqual([62]);
    expect(tune(sung([[null, 0.5]], { noise: 0.01 }))).toEqual([]);
    expect(tune(sung([[60, 0.5], [72, 0.03], [60, 0.5]])).map((n) => n.pitch)).toEqual([60]);
    expect(tune(new Float32Array(RATE))).toEqual([]);
  });

  it("still hears the tune through a noisy room", () => {
    expect(tune(sung([[60, 0.4], [null, 0.1], [64, 0.3], [65, 0.3], [67, 0.6], [null, 0.2], [55, 0.5]], { noise: 0.1, vibrato: 0.4 })).map((n) => n.pitch)).toEqual([60, 64, 65, 67, 55]);
  });

  it("gives louder notes more strength", () => {
    const notes = tune(sung([[60, 0.4], [null, 0.1], [62, 0.4]].map(([p, d]) => [p, d] as [number | null, number])).map((x) => x).subarray(0));
    expect(notes.length).toBe(2);
    const soft = tune(new Float32Array([...sung([[60, 0.4], [null, 0.1]], { level: 0.3 }), ...sung([[62, 0.4]])]));
    expect(soft[0].loudness < 0.5 && soft[1].loudness === 1).toBe(true);
  });

  it("places the notes on the beat grid at the song's tempo, in the key", () => {
    const heard = [
      { start: 0.02, end: 0.48, pitch: 60, exact: 60.1, loudness: 1 },
      { start: 0.51, end: 0.99, pitch: 63, exact: 63.3, loudness: 0.5 },
      { start: 1.0, end: 1.6, pitch: 61, exact: 60.8, loudness: 1 },
    ];
    // 120 beats a minute: half a second is a beat.
    expect(hummedNotes(heard, 120)).toEqual([
      { pitch: 60, start: 0, length: 1, velocity: 110 },
      { pitch: 63, start: 1, length: 1, velocity: 85 },
      { pitch: 61, start: 2, length: 1.25, velocity: 110 },
    ]);
    // In C major, E♭ leans up to E and C♯ leans down to C.
    expect(hummedNotes(heard, 120, { key: { note: 0, scale: "major" } }).map((n) => n.pitch)).toEqual([60, 64, 60]);
    // Two notes on one step: the longer stays.
    expect(hummedNotes([{ start: 0, end: 0.05, pitch: 60, exact: 60, loudness: 1 }, { start: 0.06, end: 0.5, pitch: 62, exact: 62, loudness: 1 }], 120).map((n) => n.pitch)).toEqual([62]);
  });

  it("pulls a note just off the key into it, and mixes channels to one", () => {
    expect(intoKey(61, 60.6, { note: 0, scale: "major" })).toBe(60);
    expect(intoKey(61, 61.4, { note: 0, scale: "major" })).toBe(62);
    expect(intoKey(61, 61, undefined)).toBe(61);
    expect(Array.from(monoOf([new Float32Array([1, 0]), new Float32Array([0, 1])]))).toEqual([0.5, 0.5]);
  });
});
