/** The sampler (src/model/sampler.ts): its settings, what each note plays, sampler tracks made from clips, and files. */
import { describe, expect, it } from "vitest";
import { INSTRUMENTS, instrumentById, instrumentFor } from "../src/audio/instruments";
import { newSong, newTrack, parseSong, songFileText } from "../src/model/document";
import * as edits from "../src/model/edits";
import { SLICE_BASE, cleanSample, sampleNote, sliceName, soundsInUse, wholeSample } from "../src/model/sampler";
import { stepRows } from "../src/model/steps";
import type { MidiClip, Song } from "../src/model/types";

const info = { id: "snd1", name: "Voice", seconds: 2, sampleRate: 44100, channels: 1 };

/** A song with a sound track playing seconds 0.5–1.5 of a two-second recording. */
function withSoundClip(): { song: Song; clip: string; track: string } {
  const track = newTrack("audio", "", []);
  let song = edits.addTrack(newSong("Sampled"), track);
  const clip = { ...edits.makeAudioClip(track, 0, info), offset: 0.5, duration: 1 };
  song = edits.addClips(song, [clip], [info]);
  return { song, clip: clip.id, track: track.id };
}

describe("a sample's settings", () => {
  it("are kept within the sound, and refused for a sound the song hasn't got", () => {
    expect(cleanSample({ audioId: "snd1", start: -1, end: 9, root: 200, slices: 5 }, [info])).toEqual({ audioId: "snd1", start: 0, end: 2, root: 127, slices: 0, whole: false });
    expect(cleanSample({ audioId: "snd1", start: 1.5, end: 1 }, [info])).toEqual({ audioId: "snd1", start: 1.5, end: 1.52, root: 60, slices: 0, whole: false });
    expect(cleanSample({ audioId: "elsewhere" }, [info])).toBeUndefined();
    expect(wholeSample(info, 8)).toEqual({ audioId: "snd1", start: 0, end: 2, root: 60, slices: 8, whole: true });
  });
});

describe("what a note plays", () => {
  it("on the keys: the part of the sound, faster for higher notes", () => {
    const s = { ...wholeSample(info), start: 0.5, end: 1.5 };
    expect(sampleNote(s, 60)).toEqual({ offset: 0.5, duration: 1, rate: 1 });
    expect(sampleNote(s, 72)!.rate).toBeCloseTo(2);
    expect(sampleNote(s, 48)!.rate).toBeCloseTo(0.5);
    expect(sampleNote({ ...s, root: 69 }, 69)!.rate).toBe(1);
  });
  it("chopped: a slice a key from C3 up, at its own speed, and nothing elsewhere", () => {
    const s = wholeSample(info, 4);
    expect(sampleNote(s, SLICE_BASE)).toEqual({ offset: 0, duration: 0.5, rate: 1 });
    expect(sampleNote(s, SLICE_BASE + 3)).toEqual({ offset: 1.5, duration: 0.5, rate: 1 });
    expect(sampleNote(s, SLICE_BASE + 4)).toBeNull();
    expect(sampleNote(s, SLICE_BASE - 1)).toBeNull();
    expect(sliceName(s, SLICE_BASE + 2)).toBe("Slice 3");
    expect(sliceName(wholeSample(info), SLICE_BASE)).toBeNull();
  });
});

describe("a sampler track made from a sound clip", () => {
  it("comes straight after the clip's track, plays what the clip plays, and is one change", () => {
    const { song, clip, track } = withSoundClip();
    const made = edits.samplerFromClip(song, clip, 0)!;
    const t = edits.findTrack(made.song, made.trackId)!;
    expect(made.song.tracks.map((x) => x.id)).toEqual([track, made.trackId]);
    expect(t).toMatchObject({ kind: "instrument", instrument: "sampler", name: "Voice (sampler)" });
    expect(t.sample).toEqual({ audioId: "snd1", start: 0.5, end: 1.5, root: 60, slices: 0, whole: false });
    const chopped = edits.samplerFromClip(made.song, clip, 8)!;
    expect(edits.findTrack(chopped.song, chopped.trackId)).toMatchObject({ name: "Voice (chopped)", sample: { slices: 8, whole: true } });
    expect(edits.samplerFromClip(made.song, clip, 0)!.song.tracks.some((x) => x.name === "Voice (sampler) 2")).toBe(true);
  });
  it("isn't made from a clip of notes", () => {
    const track = newTrack("instrument", "piano", []);
    let song = edits.addTrack(newSong("Notes"), track);
    const clip = edits.makeMidiClip(track, 0, 4);
    song = edits.addClips(song, [clip]);
    expect(edits.samplerFromClip(song, clip.id)).toBeNull();
  });
  it("keeps the sound with the song when the clip it came from is deleted", () => {
    const { song, clip } = withSoundClip();
    const made = edits.samplerFromClip(song, clip, 0)!;
    const gone = edits.removeClips(made.song, [clip]);
    expect(gone.audio.map((a) => a.id)).toEqual(["snd1"]);
    expect([...soundsInUse(gone)]).toEqual(["snd1"]);
    // Without the sampler the sound goes too.
    expect(edits.removeTrack(gone, made.trackId).audio).toEqual([]);
  });
  it("is changed a setting at a time", () => {
    const { song, clip } = withSoundClip();
    const made = edits.samplerFromClip(song, clip, 0)!;
    const higher = edits.updateTrack(made.song, made.trackId, { sample: { root: 57, slices: 4 } });
    expect(edits.findTrack(higher, made.trackId)!.sample).toMatchObject({ root: 57, slices: 4, start: 0.5 });
    expect(edits.updateTrack(higher, made.trackId, { sample: { root: 57 } })).toBe(higher);
    expect(edits.updateTrack(higher, made.trackId, { sample: { audioId: "nowhere" } })).toBe(higher);
  });
});

describe("in the step sequencer and the instrument list", () => {
  it("shows a chopped sound's slices as rows", () => {
    const clip = { ...edits.makeMidiClip(newTrack("instrument", "sampler", []), 0, 4) } as MidiClip;
    const rows = stepRows(clip, false, undefined, wholeSample(info, 4));
    expect(rows.map((r) => r.name)).toEqual(["Slice 1", "Slice 2", "Slice 3", "Slice 4"]);
    expect(rows[0].pitch).toBe(SLICE_BASE);
  });
  it("is an instrument, silent until it has a sound", () => {
    expect(INSTRUMENTS.some((i) => i.id === "sampler")).toBe(true);
    expect(instrumentFor({ instrument: "sampler" })).toBe(instrumentById("sampler"));
    expect(instrumentFor({ instrument: "sampler", sample: wholeSample(info) }, () => undefined)).toBe(instrumentById("sampler"));
  });
});

describe("in files", () => {
  it("comes back as it was saved; a sample of a sound the file hasn't got is left out", () => {
    const { song, clip } = withSoundClip();
    const made = edits.samplerFromClip(song, clip, 8)!;
    const read = parseSong(JSON.parse(songFileText(made.song)).song)!;
    expect(read.tracks[1].sample).toEqual(edits.findTrack(made.song, made.trackId)!.sample);
    const noSound = JSON.parse(songFileText(made.song)).song;
    noSound.audio = [];
    noSound.clips = [];
    const back = parseSong(noSound)!;
    expect(back.tracks[1].instrument).toBe("sampler");
    expect("sample" in back.tracks[1]).toBe(false);
  });
});
