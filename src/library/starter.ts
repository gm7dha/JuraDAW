/**
 * The song starter: a whole first draft of a song from a few choices — a style, a key, bright or sad, and how long.
 * It's built from the library's own patterns (a drum beat, a bass line, chords and a tune that all follow the same
 * chords), laid out in named sections — Intro, Verse, Chorus… — with the parts coming in and out the way songs do:
 * the intro is just the chords, fading in; the verse adds the beat and the bass; the chorus adds the tune, with a
 * crash at its start and a fill at its end; the bridge drops the drums; the outro fades away.
 *
 * What comes back is an ordinary song: every clip is notes the user can change, move or delete. Pure.
 */
import { newSong, newTrack } from "../model/document";
import * as edits from "../model/edits";
import { MOST_TRACKS, type MidiClip, type Section, type Song, type Track } from "../model/types";
import { findPattern, makePattern } from "./catalogue";
import type { PatternNote } from "./kit";
import { KEYS, keyIndex, progression, scaleFor, scaleName, type ScaleName } from "./theory";

/** One part of a style: a library pattern, the instrument that plays it, and anything to set on its track. */
interface Part {
  pattern: string;
  instrument?: string;
  values?: Record<string, string | number>;
  track?: Partial<Pick<Track, "volume" | "reverb" | "echo" | "pump" | "crush" | "chorus">>;
}

export interface StarterStyle {
  id: string;
  name: string;
  description: string;
  bpm: number;
  /** The mood it's usually in (the user can change it). */
  scale: ScaleName;
  /** Its chords: an id from PROGRESSIONS in theory.ts. */
  chords: string;
  drums: Part;
  bass: Part;
  harmony: Part;
  tune: Part;
}

export const STARTER_STYLES: readonly StarterStyle[] = [
  {
    id: "pop",
    name: "Pop",
    description: "Bouncy and bright: the four chords behind a hundred hits, a pop beat and a plucked tune.",
    bpm: 110,
    scale: "major",
    chords: "pop",
    drums: { pattern: "drums-pop" },
    bass: { pattern: "bass-root-fifth", instrument: "synth-bass" },
    harmony: { pattern: "chords-pop", instrument: "piano", values: { style: "rhythm", low: "no" } },
    tune: { pattern: "melody-arp-up", instrument: "pluck", track: { echo: 0.15 } },
  },
  {
    id: "rock",
    name: "Rock",
    description: "Three chords and the truth: a rock beat, driving eighth-note bass and strummed guitar.",
    bpm: 124,
    scale: "major",
    chords: "rock",
    drums: { pattern: "drums-rock" },
    bass: { pattern: "bass-eighths", instrument: "bass" },
    harmony: { pattern: "chords-rock", instrument: "guitar", values: { style: "rhythm", low: "no" } },
    tune: { pattern: "melody-call-answer", instrument: "lead" },
  },
  {
    id: "dance",
    name: "Dance",
    description: "Four on the floor on the electronic kit, octave bass, pumping pads and a bright arpeggio.",
    bpm: 124,
    scale: "minor",
    chords: "sad",
    drums: { pattern: "drums-house" },
    bass: { pattern: "bass-octaves", instrument: "synth-bass" },
    harmony: { pattern: "chords-sad", instrument: "pad", values: { low: "no" }, track: { pump: 0.6 } },
    tune: { pattern: "melody-arp-up", instrument: "supersaw", values: { speed: "sixteenths" }, track: { volume: 0.6, pump: 0.4 } },
  },
  {
    id: "hiphop",
    name: "Hip-hop",
    description: "Laid-back boom-bap with jazzy electric piano chords and a twinkling music box on top.",
    bpm: 90,
    scale: "minor",
    chords: "sad",
    drums: { pattern: "drums-hiphop" },
    bass: { pattern: "bass-roots", instrument: "bass" },
    harmony: { pattern: "chords-sad", instrument: "electric-piano", values: { type: "sevenths", low: "no" } },
    tune: { pattern: "melody-music-box", instrument: "music-box", track: { volume: 0.6 } },
  },
  {
    id: "trap",
    name: "Trap",
    description: "The 808 kit's ticking hats, a booming 808 bass and dark, epic chords.",
    bpm: 140,
    scale: "minor",
    chords: "epic",
    drums: { pattern: "drums-trap" },
    bass: { pattern: "bass-808", instrument: "bass-808", track: { volume: 0.55 } },
    harmony: { pattern: "chords-epic", instrument: "glass-pad", values: { low: "no" } },
    tune: { pattern: "melody-arp-wave", instrument: "bells", track: { volume: 0.55, echo: 0.2 } },
  },
  {
    id: "lofi",
    name: "Lo-fi",
    description: "Dusty, sleepy beats to study to: soft drums, felt piano sevenths and a gentle music box.",
    bpm: 78,
    scale: "major",
    chords: "jazz",
    drums: { pattern: "drums-lofi", track: { crush: 0.25 } },
    bass: { pattern: "bass-roots", instrument: "bass" },
    harmony: { pattern: "chords-jazz", instrument: "felt-piano", values: { type: "sevenths", low: "no" }, track: { chorus: 0.3 } },
    tune: { pattern: "melody-music-box", instrument: "kalimba", track: { volume: 0.6, echo: 0.2 } },
  },
  {
    id: "ballad",
    name: "Ballad",
    description: "Slow and heartfelt: the Canon's chords as rippling piano, soft drums and a flute tune.",
    bpm: 72,
    scale: "major",
    chords: "canon",
    drums: { pattern: "drums-ballad" },
    bass: { pattern: "bass-roots", instrument: "bass" },
    harmony: { pattern: "chords-canon", instrument: "piano", values: { style: "arpeggio", low: "no" }, track: { reverb: 0.3 } },
    tune: { pattern: "melody-call-answer", instrument: "flute", track: { reverb: 0.3 } },
  },
  {
    id: "film",
    name: "Film score",
    description: "Big and dramatic: half-time drums, deep sub bass, held strings and brass calling over the top.",
    bpm: 84,
    scale: "minor",
    chords: "epic",
    drums: { pattern: "drums-halftime" },
    bass: { pattern: "bass-roots", instrument: "sub-bass" },
    harmony: { pattern: "chords-epic", instrument: "strings", values: { low: "no" }, track: { reverb: 0.4 } },
    tune: { pattern: "melody-call-answer", instrument: "brass", track: { reverb: 0.35 } },
  },
];

export type StarterLength = "short" | "usual" | "long";

export const STARTER_LENGTHS: readonly { value: StarterLength; label: string }[] = [
  { value: "short", label: "Short (about 24 bars): intro, verse, chorus, outro" },
  { value: "usual", label: "Usual (about 40 bars): two verses and choruses" },
  { value: "long", label: "Long (about 56 bars): with a bridge and a last chorus" },
];

/** The kinds of section, and which parts play in each. */
type SectionKind = "intro" | "verse" | "chorus" | "bridge" | "outro";

const PLAN: Record<StarterLength, readonly [SectionKind, number][]> = {
  short: [
    ["intro", 4],
    ["verse", 8],
    ["chorus", 8],
    ["outro", 4],
  ],
  usual: [
    ["intro", 4],
    ["verse", 8],
    ["chorus", 8],
    ["verse", 8],
    ["chorus", 8],
    ["outro", 4],
  ],
  long: [
    ["intro", 4],
    ["verse", 8],
    ["chorus", 8],
    ["verse", 8],
    ["chorus", 8],
    ["bridge", 8],
    ["chorus", 8],
    ["outro", 4],
  ],
};

const SECTION_WORD: Record<SectionKind, string> = { intro: "Intro", verse: "Verse", chorus: "Chorus", bridge: "Bridge", outro: "Outro" };

/** How loud a verse's clips play against the chorus's. */
const VERSE_GAIN = 0.75;

type PartName = "drums" | "bass" | "harmony" | "tune";

const PLAYS: Record<SectionKind, readonly PartName[]> = {
  intro: ["harmony"],
  verse: ["drums", "bass", "harmony"],
  chorus: ["drums", "bass", "harmony", "tune"],
  bridge: ["bass", "harmony", "tune"],
  outro: ["harmony", "bass"],
};

export interface StarterChoices {
  style: string;
  /** A key's name, as the library writes it: "C", "F#", "Bb"… */
  key: string;
  scale: ScaleName;
  length: StarterLength;
}

export function starterStyle(id: unknown): StarterStyle {
  return STARTER_STYLES.find((s) => s.id === id) ?? STARTER_STYLES[0];
}

/** Choices made safe: anything odd is the style's own or the usual. */
export function cleanStarter(raw: Partial<Record<keyof StarterChoices, unknown>>): StarterChoices {
  const style = starterStyle(raw.style);
  return {
    style: style.id,
    key: KEYS.some((k) => k.value === raw.key) ? String(raw.key) : "C",
    // Some chords only come in one mood (the Epic chords are always minor).
    scale: scaleFor(style.chords, raw.scale === "major" || raw.scale === "minor" ? raw.scale : style.scale),
    length: raw.length === "short" || raw.length === "long" ? raw.length : "usual",
  };
}

/** Whether a style's chords can be played both bright and sad. */
export const moodCanChange = (style: StarterStyle): boolean => !progression(style.chords).scale;

/** A pattern's notes repeated end to end to fill `beats`, and cut there. */
function tiled(notes: readonly PatternNote[], once: number, beats: number): PatternNote[] {
  const out: PatternNote[] = [];
  for (let from = 0; from < beats - 1e-6; from += once) {
    for (const n of notes) {
      const start = from + n.start;
      if (start < beats - 1e-6) out.push({ ...n, start, length: Math.min(n.length, beats - start) });
    }
  }
  return out;
}

/** The notes one part plays through a section. */
function partNotes(style: StarterStyle, part: PartName, kind: SectionKind, bars: number, choices: StarterChoices): PatternNote[] {
  const spec = style[part];
  const pattern = findPattern(spec.pattern);
  if (!pattern) return [];
  const beats = bars * 4;
  if (part === "drums") {
    // The verse ends with a fill into the chorus; the chorus starts with a crash and also ends with a fill.
    const values = { ...spec.values, bars, ending: kind === "verse" || kind === "chorus" ? "fill" : "same", crash: kind === "chorus" ? "crash" : "plain" };
    return makePattern(pattern, values).notes;
  }
  const made = makePattern(pattern, { ...spec.values, key: choices.key, scale: choices.scale, chords: style.chords, times: 1 });
  let notes = tiled(made.notes, made.length, beats);
  // The outro's bass just holds each chord's lowest note for the first beat — something to fade away on.
  if (part === "bass" && kind === "outro") notes = notes.filter((n) => n.start % 4 < 1e-6).map((n) => ({ ...n, length: Math.min(4, beats - n.start) }));
  return notes;
}

/** A name for the song: "Pop song in A minor". */
export function starterName(choices: StarterChoices): string {
  const key = KEYS.find((k) => k.value === choices.key)?.label.split(" / ")[0] ?? choices.key;
  return `${starterStyle(choices.style).name} song in ${key} ${choices.scale}`;
}

/** How many bars a song of this length will have. */
export const starterBars = (length: StarterLength): number => PLAN[length].reduce((sum, [, bars]) => sum + bars, 0);

/**
 * A whole first draft of a song, as an ordinary song: four tracks (drums, bass, chords, tune), a clip on each for every
 * section it plays in (named after the section), the sections named along the ruler, the style's tempo and the key.
 */
export function starterSong(raw: Partial<Record<keyof StarterChoices, unknown>>, name?: string): Song {
  const choices = cleanStarter(raw);
  const style = starterStyle(choices.style);
  let song = newSong(name ?? starterName(choices));
  song = edits.setBpm(song, style.bpm);
  song = edits.setKey(song, { note: keyIndex(choices.key), scale: scaleName(choices.scale) });

  // The four tracks, in order.
  const tracks: Record<PartName, Track> = {} as Record<PartName, Track>;
  let after: string | null = null;
  for (const part of ["drums", "bass", "harmony", "tune"] as const) {
    const spec = style[part];
    const pattern = findPattern(spec.pattern);
    const base = newTrack("instrument", spec.instrument ?? pattern?.instrument ?? "piano", song.tracks);
    const extra = Object.fromEntries(Object.entries(spec.track ?? {}).filter(([, v]) => v !== undefined));
    const track: Track = { ...base, ...extra };
    song = edits.addTrack(song, track, after);
    after = track.id;
    tracks[part] = track;
  }
  if (song.tracks.length > MOST_TRACKS) return song;

  // The sections, and each part's clip in each.
  const sections: Section[] = [];
  const seen: Partial<Record<SectionKind, number>> = {};
  const clips: MidiClip[] = [];
  let beat = 0;
  for (const [kind, bars] of PLAN[choices.length]) {
    seen[kind] = (seen[kind] ?? 0) + 1;
    const sectionName = seen[kind] === 1 ? SECTION_WORD[kind] : `${SECTION_WORD[kind]} ${seen[kind]}`;
    sections.push({ beat, name: sectionName });
    const beats = bars * 4;
    for (const part of PLAYS[kind]) {
      const notes = partNotes(style, part, kind, bars, choices);
      if (!notes.length) continue;
      const clip: MidiClip = { ...edits.makeMidiClip(tracks[part], beat, beats, sectionName), notes: edits.makeNotes(notes) };
      // The intro swells in; the outro fades away.
      if (kind === "intro") clip.fadeIn = beats / 2;
      if (kind === "outro") clip.fadeOut = beats;
      // Verses sit a little lower, so the chorus lifts.
      if (kind === "verse") clip.gain = VERSE_GAIN;
      clips.push(clip);
    }
    beat += beats;
  }
  song = edits.addClips(song, clips);
  song = edits.setSections(song, sections);
  return song;
}
