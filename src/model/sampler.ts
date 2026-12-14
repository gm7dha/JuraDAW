/**
 * The sampler (pure): a sound of the song — a recording or a sound file — played as an instrument. On the keys, the
 * note it was made at plays it as it is and other notes play it faster (higher) or slower (lower). Chopped, it's cut
 * into equal slices, one a key from C3 up, so a drum loop or a phrase can be played back in a new order.
 */
import type { AudioInfo, Sample, Song, Track } from "./types";

export const SAMPLER_INSTRUMENT = "sampler";

/** The key the first slice is on (C3); the others follow up the keys. */
export const SLICE_BASE = 48;
/** How many slices a sound can be cut into. */
export const SLICE_CHOICES = [4, 8, 16] as const;
/** The shortest part of a sound that can be used (seconds). */
export const SHORTEST_SAMPLE = 0.02;

const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** A sample of a whole sound, played on the keys at middle C. */
export function wholeSample(info: AudioInfo, slices = 0): Sample {
  return { audioId: info.id, start: 0, end: r6(info.seconds), root: 60, slices, whole: slices > 0 };
}

/** Settings made safe against the sound they use (its length), or undefined when the sound isn't the song's. */
export function cleanSample(v: unknown, audio: readonly AudioInfo[]): Sample | undefined {
  if (!v || typeof v !== "object") return undefined;
  const o = v as Record<string, unknown>;
  const info = audio.find((a) => a.id === o.audioId);
  if (!info) return undefined;
  const num = (x: unknown, fallback: number) => (typeof x === "number" && Number.isFinite(x) ? x : fallback);
  const start = r6(clamp(num(o.start, 0), 0, Math.max(0, info.seconds - SHORTEST_SAMPLE)));
  const end = r6(clamp(num(o.end, info.seconds), start + SHORTEST_SAMPLE, info.seconds));
  const slices = SLICE_CHOICES.find((n) => n === o.slices) ?? 0;
  return { audioId: info.id, start, end, root: Math.round(clamp(num(o.root, 60), 0, 127)), slices, whole: typeof o.whole === "boolean" ? o.whole : slices > 0 };
}

/** Whether two samples are the same. */
export function sameSample(a: Sample | undefined, b: Sample | undefined): boolean {
  return !!a && !!b && a.audioId === b.audioId && a.start === b.start && a.end === b.end && a.root === b.root && a.slices === b.slices && a.whole === b.whole;
}

/** What a note plays: where in the sound to start, for how long at most (seconds), and how fast — or null for silence. */
export function sampleNote(sample: Sample, pitch: number): { offset: number; duration: number; rate: number } | null {
  const length = sample.end - sample.start;
  if (!(length > 0)) return null;
  if (sample.slices > 0) {
    const i = pitch - SLICE_BASE;
    if (i < 0 || i >= sample.slices) return null;
    const each = length / sample.slices;
    return { offset: sample.start + i * each, duration: each, rate: 1 };
  }
  return { offset: sample.start, duration: length, rate: Math.pow(2, (pitch - sample.root) / 12) };
}

/** A slice's name ("Slice 3"), or null for a key that has no slice. */
export function sliceName(sample: Sample, pitch: number): string | null {
  const i = pitch - SLICE_BASE;
  return sample.slices > 0 && i >= 0 && i < sample.slices ? `Slice ${i + 1}` : null;
}

/** The sounds a song's sampler tracks play (kept with the song, though no clip plays them). */
export function samplerSoundIds(tracks: readonly Pick<Track, "sample">[]): string[] {
  return tracks.flatMap((t) => (t.sample ? [t.sample.audioId] : []));
}

/** Every sound a song uses: its sound clips' and its sampler tracks'. */
export function soundsInUse(song: Pick<Song, "clips" | "tracks">): Set<string> {
  return new Set([...song.clips.flatMap((c) => (c.kind === "audio" ? [c.audioId] : [])), ...samplerSoundIds(song.tracks)]);
}
