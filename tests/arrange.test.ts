/** Arranging (src/model/arrange.ts): inserting, deleting and repeating bars across every track, and loosening notes. */
import { describe, expect, it } from "vitest";
import { cutAt, deleteBars, insertBars, loosened, repeatBars, LOOSEN_LOUDNESS, LOOSEN_TIMING } from "../src/model/arrange";
import { newSong, newTrack } from "../src/model/document";
import * as edits from "../src/model/edits";
import type { MidiClip, Song } from "../src/model/types";

/** Two tracks: a 2-bar clip from bar 1 and one from bar 3 on the first; a 4-bar clip from bar 2 on the second (crossing bars 2–5). */
function song(): { song: Song; a: string; b: string } {
  const a = newTrack("instrument", "piano", []);
  const b = newTrack("instrument", "bass", [a]);
  let s = edits.addTrack(edits.addTrack(newSong("Arrange"), a), b);
  const one: MidiClip = { ...edits.makeMidiClip(a, 0, 8), name: "One", notes: edits.makeNotes([{ pitch: 60, start: 0, length: 1, velocity: 100 }, { pitch: 62, start: 5, length: 1, velocity: 100 }]) };
  const two: MidiClip = { ...edits.makeMidiClip(a, 8, 8), name: "Two" };
  const long: MidiClip = { ...edits.makeMidiClip(b, 4, 16), name: "Long", notes: edits.makeNotes([{ pitch: 36, start: 0, length: 4, velocity: 100 }, { pitch: 38, start: 6, length: 1, velocity: 90 }]) };
  s = edits.addClips(s, [one, two, long]);
  s = edits.setSections(s, [{ beat: 0, name: "Intro" }, { beat: 8, name: "Chorus" }, { beat: 16, name: "Outro" }]);
  s = edits.setAutomation(s, a.id, "volume", [{ beat: 0, value: 0.8 }, { beat: 10, value: 0.4 }, { beat: 20, value: 0.6 }]);
  return { song: s, a: a.id, b: b.id };
}
const starts = (s: Song, trackId: string) => s.clips.filter((c) => c.trackId === trackId).map((c) => c.start).sort((x, y) => x - y);
/** Every note as [pitch, start in the song], in order: what's heard. */
const heard = (s: Song, trackId: string) =>
  s.clips
    .filter((c): c is MidiClip => c.trackId === trackId && c.kind === "midi")
    .flatMap((c) => c.notes.filter((n) => n.start < c.length).map((n) => [n.pitch, c.start + n.start]))
    .sort((x, y) => x[1] - y[1]);

describe("cutting at a beat", () => {
  it("splits only the clips that cross it, keeping every note where it was heard", () => {
    const { song: s, b } = song();
    const cut = cutAt(s, 8);
    expect(starts(cut, b)).toEqual([4, 8]);
    expect(heard(cut, b)).toEqual(heard(s, b));
    // Where no clip crosses, nothing changes at all.
    expect(cutAt(s, 0)).toBe(s);
  });
});

describe("inserting bars", () => {
  it("moves everything from that place later, on every track, with automation and sections", () => {
    const { song: s, a, b } = song();
    const out = insertBars(s, 8, 4);
    expect(starts(out, a)).toEqual([0, 12]);
    // The long clip crossing bar 3 is cut there: its first part stays, the rest moves on.
    expect(starts(out, b)).toEqual([4, 12]);
    expect(heard(out, b)).toEqual([[36, 4], [38, 14]]);
    expect(out.sections!.map((x) => x.beat)).toEqual([0, 12, 20]);
    expect(edits.findTrack(out, a)!.automation!.volume!.map((p) => p.beat)).toEqual([0, 14, 24]);
  });
  it("won't push anything past the longest a song can be", () => {
    const { song: s } = song();
    expect(insertBars(s, 0, 1e9)).toBe(s);
  });
});

describe("deleting bars", () => {
  it("takes the bars out on every track and closes the gap", () => {
    const { song: s, a, b } = song();
    const out = deleteBars(s, 8, 16);
    expect(starts(out, a)).toEqual([0]);
    expect(heard(out, b)).toEqual([[36, 4]]);
    expect(out.clips.filter((c) => c.trackId === b).map((c) => [c.start, (c as MidiClip).length]).sort()).toEqual([[4, 4], [8, 4]]);
    expect(out.sections!.map((x) => [x.beat, x.name])).toEqual([[0, "Intro"], [8, "Outro"]]);
    expect(edits.findTrack(out, a)!.automation!.volume!.map((p) => p.beat)).toEqual([0, 12]);
  });
});

describe("repeating bars", () => {
  it("plays a section again straight after itself and moves the rest later", () => {
    const { song: s, a, b } = song();
    const out = repeatBars(s, 8, 16);
    expect(starts(out, a)).toEqual([0, 8, 16]);
    expect(heard(out, b)).toEqual([[36, 4], [38, 10], [38, 18]]);
    expect(out.sections!.map((x) => [x.beat, x.name])).toEqual([[0, "Intro"], [8, "Chorus"], [16, "Chorus 2"], [24, "Outro"]]);
    expect(edits.findTrack(out, a)!.automation!.volume!.map((p) => p.beat)).toEqual([0, 10, 18, 28]);
    // The copies are new clips with new notes, not the same ones.
    const ids = out.clips.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    const notes = out.clips.flatMap((c) => (c.kind === "midi" ? c.notes.map((n) => n.id) : []));
    expect(new Set(notes).size).toBe(notes.length);
  });
  it("does nothing for an empty stretch", () => {
    const { song: s } = song();
    expect(repeatBars(s, 8, 8)).toBe(s);
  });
});

describe("loosening notes up", () => {
  it("moves each note a little in time and loudness, the same every time", () => {
    const notes = Array.from({ length: 50 }, (_, i) => ({ id: `n${i}`, start: i * 0.5, velocity: 100 }));
    const out = loosened(notes, 7);
    expect(out).toEqual(loosened(notes, 7));
    expect(out.some((n, i) => n.start !== notes[i].start)).toBe(true);
    for (const [i, n] of out.entries()) {
      expect(Math.abs(n.start - notes[i].start)).toBeLessThanOrEqual(LOOSEN_TIMING + 1e-9);
      expect(Math.abs(n.velocity - 100)).toBeLessThanOrEqual(LOOSEN_LOUDNESS);
    }
    expect(loosened([{ id: "x", start: 0, velocity: 127 }], 3)[0].start).toBeGreaterThanOrEqual(0);
  });
});
