/** The song starter (src/library/starter.ts): a whole first draft of a song from a style, a key, a mood and a length. */
import { describe, expect, it } from "vitest";
import { BASS_INSTRUMENTS } from "../src/library/catalogue";
import { INSTRUMENT_IDS } from "../src/mcp/tools";
import { cleanStarter, moodCanChange, STARTER_LENGTHS, STARTER_STYLES, starterBars, starterName, starterSong } from "../src/library/starter";
import { isDrumKit, parseSong } from "../src/model/document";
import { songLength } from "../src/model/time";
import type { MidiClip } from "../src/model/types";

describe("song starter", () => {
  it("makes every style, in both moods and every length, as a tidy song", () => {
    for (const style of STARTER_STYLES) {
      for (const scale of ["major", "minor"] as const) {
        for (const { value: length } of STARTER_LENGTHS) {
          const song = starterSong({ style: style.id, key: "A", scale, length });
          const what = `${style.id} ${scale} ${length}`;
          expect(song.tracks.length).toBe(4);
          expect(isDrumKit(song.tracks[0].instrument)).toBe(true);
          expect(BASS_INSTRUMENTS.includes(song.tracks[1].instrument)).toBe(true);
          for (const t of song.tracks) expect((INSTRUMENT_IDS as readonly string[]).includes(t.instrument), `${what}: ${t.instrument}`).toBe(true);
          expect(song.bpm).toBe(style.bpm);
          expect(songLength(song)).toBe(starterBars(length) * 4);
          expect(song.sections?.[0]).toEqual({ beat: 0, name: "Intro" });
          expect(new Set(song.sections?.map((x) => x.name)).size).toBe(song.sections?.length);
          // Every track has notes; no clip lies over another; every note is inside its clip.
          for (const t of song.tracks) {
            const clips = song.clips.filter((c) => c.trackId === t.id).sort((a, b) => a.start - b.start) as MidiClip[];
            expect(clips.length > 0, `${what}: ${t.name} has clips`).toBe(true);
            clips.forEach((c, i) => {
              if (i) expect(c.start >= clips[i - 1].start + clips[i - 1].length - 1e-9, `${what}: clips apart`).toBe(true);
              expect(c.notes.length > 0).toBe(true);
              for (const n of c.notes) expect(n.start >= 0 && n.start + n.length <= c.length + 1e-6 && n.pitch >= 0 && n.pitch <= 127).toBe(true);
            });
          }
          // The intro is only the chords, fading in; the outro fades away.
          const intro = song.clips.filter((c) => c.start === 0);
          expect(intro.length).toBe(1);
          expect(intro[0].fadeIn).toBe(8);
          const outro = song.clips.filter((c) => c.name === "Outro");
          expect(outro.length > 0 && outro.every((c) => c.fadeOut === (c as MidiClip).length)).toBe(true);
          // It survives being written to a file and read back.
          const again = parseSong(JSON.parse(JSON.stringify(song)));
          expect(again?.clips.length).toBe(song.clips.length);
        }
      }
    }
  });

  it("plays the tune only in the choruses and the bridge, and the drums never in the intro, bridge or outro", () => {
    const song = starterSong({ style: "pop", length: "long" });
    const tune = song.tracks[3].id;
    const drums = song.tracks[0].id;
    expect(song.clips.filter((c) => c.trackId === tune).map((c) => c.name)).toEqual(["Chorus", "Chorus 2", "Bridge", "Chorus 3"]);
    expect(song.clips.filter((c) => c.trackId === drums).map((c) => c.name)).toEqual(["Verse", "Chorus", "Verse 2", "Chorus 2", "Chorus 3"]);
  });

  it("follows the key and mood chosen", () => {
    const song = starterSong({ style: "pop", key: "D", scale: "minor" });
    expect(song.key).toEqual({ note: 2, scale: "minor" });
    // Every chord and tune note is in D minor (D E F G A B♭ C).
    const inKey = new Set([2, 4, 5, 7, 9, 10, 0]);
    for (const t of song.tracks.slice(1)) for (const c of song.clips.filter((x) => x.trackId === t.id) as MidiClip[]) for (const n of c.notes) expect(inKey.has(n.pitch % 12), `${t.name} ${n.pitch}`).toBe(true);
  });

  it("makes odd choices safe", () => {
    expect(cleanStarter({ style: "polka", key: "H", scale: "sideways", length: 9 })).toEqual({ style: "pop", key: "C", scale: "major", length: "usual" });
    // The Epic chords only come in minor.
    expect(cleanStarter({ style: "trap", scale: "major" }).scale).toBe("minor");
    expect(moodCanChange(STARTER_STYLES.find((s) => s.id === "trap")!)).toBe(false);
    expect(starterName(cleanStarter({ style: "lofi", key: "Eb", scale: "major" }))).toBe("Lo-fi song in E♭ major");
    expect(starterSong({}, "My song").name).toBe("My song");
  });
});
