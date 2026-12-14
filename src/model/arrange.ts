/**
 * Arranging a whole song (pure): making room for new bars, taking bars out, and repeating a stretch — a section — straight
 * after itself. Every track moves together: clips (cut where they cross the edges, so nothing is lost or doubled),
 * automation lines and the named sections. Each is one change, so one undo puts it back.
 */
import { MOST_BEATS, MOST_CLIPS, newId } from "./document";
import { splitClip } from "./edits";
import { soundsInUse } from "./sampler";
import { clipEnd } from "./time";
import type { AutoPoint, Automation, Clip, Section, Song, Track } from "./types";

const EPS = 1e-6;
const r6 = (v: number) => Math.round(v * 1e6) / 1e6;

/** The song with every clip that crosses a beat cut in two there. */
export function cutAt(song: Song, beat: number): Song {
  let out = song;
  for (const c of song.clips) {
    if (c.start < beat - EPS && clipEnd(c, song.bpm) > beat + EPS) out = splitClip(out, c.id, beat)?.song ?? out;
  }
  return out;
}

/** A track's lines with every point passed through `move` (null drops it). */
function movePoints(track: Track, move: (p: AutoPoint) => AutoPoint | null): Track {
  if (!track.automation) return track;
  const automation: Automation = {};
  let changed = false;
  for (const [param, points] of Object.entries(track.automation) as [keyof Automation, AutoPoint[]][]) {
    const moved = points.map(move).filter((p): p is AutoPoint => !!p);
    if (moved.length !== points.length || moved.some((p, i) => p !== points[i])) changed = true;
    if (moved.length) automation[param] = moved;
  }
  if (!changed) return track;
  const next: Track = { ...track, automation };
  if (!Object.keys(automation).length) delete next.automation;
  return next;
}

/** Sections passed through `move`, the field left out when none are left. */
function withSections(song: Song, move: (s: Section) => Section | null): Song {
  if (!song.sections) return song;
  const sections = song.sections.map(move).filter((s): s is Section => !!s);
  const next: Song = { ...song, sections };
  if (!sections.length) delete next.sections;
  return next;
}

/** Everything from a beat on moved later by `beats`: room for new, empty bars. The same song when it would run past the longest a song can be. */
export function insertBars(song: Song, at: number, beats: number): Song {
  if (!(beats > 0) || at < 0) return song;
  const cut = cutAt(song, at);
  const later = (b: number) => b >= at - EPS;
  if (cut.clips.some((c) => later(c.start) && clipEnd(c, cut.bpm) + beats > MOST_BEATS + EPS)) return song;
  let out: Song = {
    ...cut,
    clips: cut.clips.map((c) => (later(c.start) ? { ...c, start: r6(c.start + beats) } : c)),
    tracks: cut.tracks.map((t) => movePoints(t, (p) => (later(p.beat) ? { ...p, beat: r6(p.beat + beats) } : p))),
  };
  out = withSections(out, (s) => (later(s.beat) ? { ...s, beat: r6(s.beat + beats) } : s));
  if (later(out.loop.start)) out = { ...out, loop: { ...out.loop, start: r6(out.loop.start + beats), end: r6(out.loop.end + beats) } };
  return out;
}

/** The bars between two beats taken out, and everything after them moved up to close the gap. */
export function deleteBars(song: Song, from: number, to: number): Song {
  if (!(to > from) || from < 0) return song;
  const span = to - from;
  const cut = cutAt(cutAt(song, from), to);
  const inside = (b: number) => b >= from - EPS && b < to - EPS;
  const after = (b: number) => b >= to - EPS;
  const shift = (b: number) => (after(b) ? r6(b - span) : b);
  let out: Song = {
    ...cut,
    clips: cut.clips.filter((c) => !inside(c.start)).map((c) => (after(c.start) ? { ...c, start: shift(c.start) } : c)),
    tracks: cut.tracks.map((t) => movePoints(t, (p) => (inside(p.beat) ? null : after(p.beat) ? { ...p, beat: shift(p.beat) } : p))),
  };
  out = withSections(out, (s) => (inside(s.beat) ? null : after(s.beat) ? { ...s, beat: shift(s.beat) } : s));
  if (after(out.loop.start)) out = { ...out, loop: { ...out.loop, start: shift(out.loop.start), end: shift(out.loop.end) } };
  // A song whose sounds were all in those bars keeps no sound it doesn't use.
  const used = soundsInUse(out);
  if (out.audio.some((a) => !used.has(a.id))) out = { ...out, audio: out.audio.filter((a) => used.has(a.id)) };
  return out;
}

/** A name not yet used by a section: "Chorus" → "Chorus 2" (or 3…). */
function freshName(name: string, taken: Set<string>): string {
  const base = name.replace(/\s+\d+$/, "");
  for (let i = 2; ; i++) {
    const tried = `${base} ${i}`;
    if (!taken.has(tried)) return tried;
  }
}

/**
 * The bars between two beats played again straight after themselves: everything after them moves later to make room,
 * and the clips, automation and section names in them are copied into the space. The same song when it won't fit.
 */
export function repeatBars(song: Song, from: number, to: number): Song {
  const span = to - from;
  if (!(span > 0) || from < 0) return song;
  const cut = cutAt(cutAt(song, from), to);
  const inside = (b: number) => b >= from - EPS && b < to - EPS;
  const copied = cut.clips.filter((c) => inside(c.start));
  if (cut.clips.length + copied.length > MOST_CLIPS) return song;
  const roomy = insertBars(cut, to, span);
  if (roomy === cut) return song;
  const copies: Clip[] = copied.map((c) =>
    c.kind === "midi" ? { ...c, id: newId("c"), start: r6(c.start + span), notes: c.notes.map((n) => ({ ...n, id: newId("n") })) } : { ...c, id: newId("c"), start: r6(c.start + span) },
  );
  let out: Song = {
    ...roomy,
    clips: [...roomy.clips, ...copies],
    tracks: roomy.tracks.map((t) => {
      if (!t.automation) return t;
      const automation: Automation = {};
      for (const [param, points] of Object.entries(t.automation) as [keyof Automation, AutoPoint[]][]) {
        const extra = points.filter((p) => inside(p.beat)).map((p) => ({ ...p, beat: r6(p.beat + span) }));
        automation[param] = [...points, ...extra].sort((a, b) => a.beat - b.beat);
      }
      return { ...t, automation };
    }),
  };
  if (roomy.sections?.some((s) => inside(s.beat))) {
    const taken = new Set(roomy.sections.map((s) => s.name));
    const extra = roomy.sections.filter((s) => inside(s.beat)).map((s) => {
      const name = freshName(s.name, taken);
      taken.add(name);
      return { beat: r6(s.beat + span), name };
    });
    out = { ...out, sections: [...roomy.sections, ...extra].sort((a, b) => a.beat - b.beat) };
  }
  return out;
}

// ── Loosen up: notes made a touch uneven, as a person plays ──

/** A small, steady stream of random numbers 0–1 (the same every time for the same seed). */
function randomFrom(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** How far "Loosen up" moves a note at most: a thirty-second of a beat either way, and 12 in loudness either way. */
export const LOOSEN_TIMING = 1 / 32;
export const LOOSEN_LOUDNESS = 12;

/** Notes made a touch uneven in timing and loudness — never before the clip's start, and loudness kept 1–127. */
export function loosened<N extends { id: string; start: number; velocity: number }>(notes: readonly N[], seed = 1): { id: string; start: number; velocity: number }[] {
  const random = randomFrom(seed);
  return notes.map((n) => ({
    id: n.id,
    start: r6(Math.max(0, n.start + (random() * 2 - 1) * LOOSEN_TIMING)),
    velocity: Math.min(127, Math.max(1, Math.round(n.velocity + (random() * 2 - 1) * LOOSEN_LOUDNESS))),
  }));
}
