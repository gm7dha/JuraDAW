/**
 * Turning one thing into another, the song's side of it (pure):
 *  - a sound clip of a hummed or sung tune → notes on a new instrument track (`withHummedTrack`; the notes come from
 *    hum.ts),
 *  - a track → a recording of it on a new sound track, the track itself muted (`recordingPlan` says what to mix down,
 *    `withRecording` puts the recording in).
 */
import { newTrack } from "./document";
import { addClips, addTrack, makeAudioClip, makeMidiClip, makeNotes, updateTrack } from "./edits";
import type { HummedNote } from "./hum";
import { clipLength } from "./time";
import { MOST_TRACKS, type AudioClip, type AudioInfo, type Song, type Track } from "./types";

/** The instrument a hummed tune is first played on (the user can pick another). */
export const HUM_INSTRUMENT = "piano";

/** A track name like `base`, not yet taken (case aside): "base", then "base 2"… */
function freeName(song: Song, base: string): string {
  const names = new Set(song.tracks.map((t) => t.name.toLowerCase()));
  const short = base.slice(0, 70);
  let name = short;
  for (let i = 2; names.has(name.toLowerCase()); i++) name = `${short} ${i}`;
  return name;
}

/**
 * The tune heard in a sound clip, as a new instrument track straight after the clip's, with one clip at the same place
 * holding the notes (as long as the sound clip, in whole beats). Null when there's no such clip, no notes, or no room
 * for another track.
 */
export function withHummedTrack(song: Song, clipId: string, notes: readonly HummedNote[]): { song: Song; trackId: string; clipId: string } | null {
  const clip = song.clips.find((c) => c.id === clipId);
  if (!clip || clip.kind !== "audio" || !notes.length || song.tracks.length >= MOST_TRACKS) return null;
  const track: Track = { ...newTrack("instrument", HUM_INSTRUMENT, song.tracks), name: freeName(song, `${clip.name} (notes)`) };
  const lastEnd = Math.max(...notes.map((n) => n.start + n.length));
  const length = Math.max(Math.ceil(clipLength(clip, song.bpm) - 1e-6), Math.ceil(lastEnd - 1e-6), 1);
  const made = { ...makeMidiClip(track, clip.start, length, clip.name), notes: makeNotes(notes) };
  const withTrack = addTrack(song, track, clip.trackId);
  return { song: addClips(withTrack, [made]), trackId: track.id, clipId: made.id };
}

/** How loud the recording's clip plays: the mixdown leaves room for many tracks (the mixer's headroom, a half), so one track alone is put back up. */
export const RECORDING_GAIN = 2;

/**
 * What to mix down to make a recording of a track: a song of just that track (heard, not muted or soloed) and its
 * clips, with the master volume as made and no finishing touches, from its first clip's start to its last clip's end.
 * Null when the track has no clips or no notes to play.
 */
export function recordingPlan(song: Song, trackId: string): { song: Song; from: number; to: number } | null {
  const track = song.tracks.find((t) => t.id === trackId);
  if (!track) return null;
  const clips = song.clips.filter((c) => c.trackId === trackId);
  if (!clips.length || (track.kind === "instrument" && clips.every((c) => c.kind === "midi" && !c.notes.length))) return null;
  const from = Math.min(...clips.map((c) => c.start));
  const to = Math.max(...clips.map((c) => c.start + clipLength(c, song.bpm)));
  const alone: Song = { ...song, tracks: [{ ...track, mute: false, solo: false }], clips, master: 0.8, finish: undefined, loop: { ...song.loop, on: false } };
  return { song: alone, from, to };
}

/**
 * The recording put in: a sound track straight after the track it was made from (named "<track> (recording)", in its
 * colour, with no reverb or echo of its own — they're in the recording already), the recording's clip at `from`, and the track it came from muted — so what's heard is the same, and the
 * notes are still there to go back to.
 */
export function withRecording(song: Song, trackId: string, info: AudioInfo, from: number): { song: Song; trackId: string; clipId: string } | null {
  const source = song.tracks.find((t) => t.id === trackId);
  if (!source || song.tracks.length >= MOST_TRACKS) return null;
  const track: Track = { ...newTrack("audio", "", song.tracks), name: freeName(song, `${source.name} (recording)`), colour: source.colour, reverb: 0, echo: 0 };
  const clip: AudioClip = { ...makeAudioClip(track, from, info), gain: RECORDING_GAIN };
  let next = addTrack(song, track, trackId);
  next = addClips(next, [clip], [info]);
  next = updateTrack(next, trackId, { mute: true });
  return { song: next, trackId: track.id, clipId: clip.id };
}
