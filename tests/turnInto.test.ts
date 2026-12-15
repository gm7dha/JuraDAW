/** Turning things into other things (src/model/turnInto.ts): a hummed tune into a track of notes, a track into a recording. */
import { describe, expect, it } from "vitest";
import { newSong, newTrack } from "../src/model/document";
import * as edits from "../src/model/edits";
import { HUM_INSTRUMENT, RECORDING_GAIN, recordingPlan, withHummedTrack, withRecording } from "../src/model/turnInto";
import type { AudioInfo, Song } from "../src/model/types";

const info: AudioInfo = { id: "sound-1", name: "Hum", seconds: 3, sampleRate: 44100, channels: 1 };

function songWithHum(): { song: Song; clipId: string; audioTrack: string; piano: string } {
  let song = newSong("Test");
  const audio = newTrack("audio", "", song.tracks);
  song = edits.addTrack(song, audio);
  const piano = newTrack("instrument", "piano", song.tracks);
  song = edits.addTrack(song, piano, audio.id);
  const clip = { ...edits.makeAudioClip(audio, 8, info), name: "My hum" };
  song = edits.addClips(song, [clip], [info]);
  const notes = { ...edits.makeMidiClip(piano, 4, 4), notes: edits.makeNotes([{ pitch: 60, start: 0, length: 1, velocity: 100 }]) };
  song = edits.addClips(song, [notes]);
  return { song, clipId: clip.id, audioTrack: audio.id, piano: piano.id };
}

describe("a hummed tune into notes", () => {
  it("puts the notes on a new piano track straight after the sound's, at the clip's place", () => {
    const { song, clipId, audioTrack } = songWithHum();
    const notes = [
      { pitch: 60, start: 0, length: 1, velocity: 100 },
      { pitch: 62, start: 1, length: 0.5, velocity: 80 },
    ];
    const made = withHummedTrack(song, clipId, notes)!;
    const at = made.song.tracks.findIndex((t) => t.id === made.trackId);
    expect(made.song.tracks[at - 1].id).toBe(audioTrack);
    expect(made.song.tracks[at].instrument).toBe(HUM_INSTRUMENT);
    expect(made.song.tracks[at].name).toBe("My hum (notes)");
    const clip = made.song.clips.find((c) => c.id === made.clipId)!;
    // 3 seconds at 120 beats a minute is 6 beats.
    expect(clip.kind === "midi" && clip.start === 8 && clip.length === 6 && clip.notes.map((n) => n.pitch).join() === "60,62").toBe(true);
    // A second time gets a name of its own.
    expect(withHummedTrack(made.song, clipId, notes)!.song.tracks.some((t) => t.name === "My hum (notes) 2")).toBe(true);
  });

  it("does nothing with no notes, a clip that isn't a sound, or no room", () => {
    const { song, clipId } = songWithHum();
    expect(withHummedTrack(song, clipId, [])).toBe(null);
    const midi = song.clips.find((c) => c.kind === "midi")!;
    expect(withHummedTrack(song, midi.id, [{ pitch: 60, start: 0, length: 1, velocity: 100 }])).toBe(null);
    const full = { ...song, tracks: Array.from({ length: 32 }, (_, i) => ({ ...song.tracks[1], id: `t${i}` })) };
    expect(withHummedTrack(full, clipId, [{ pitch: 60, start: 0, length: 1, velocity: 100 }])).toBe(null);
  });
});

describe("a track into a recording", () => {
  it("mixes down just that track, heard, from its first clip to its last", () => {
    const { song, piano } = songWithHum();
    const loud = edits.updateTrack(edits.setMaster(song, 0.3), piano, { mute: true });
    const plan = recordingPlan(loud, piano)!;
    expect(plan.from).toBe(4);
    expect(plan.to).toBe(8);
    expect(plan.song.tracks.map((t) => t.id)).toEqual([piano]);
    expect(plan.song.tracks[0].mute).toBe(false);
    expect(plan.song.clips.every((c) => c.trackId === piano)).toBe(true);
    expect(plan.song.master).toBe(0.8);
    // Nothing to record: an empty track, or one with only empty clips.
    const empty = newTrack("instrument", "piano", song.tracks);
    const withEmpty = edits.addClips(edits.addTrack(song, empty), [edits.makeMidiClip(empty, 0, 4)]);
    expect(recordingPlan(withEmpty, empty.id)).toBe(null);
    expect(recordingPlan(song, "nope")).toBe(null);
  });

  it("puts the recording on a sound track after the track, and mutes the track", () => {
    const { song, piano } = songWithHum();
    const rec: AudioInfo = { id: "sound-2", name: "Piano (recording)", seconds: 4.5, sampleRate: 44100, channels: 2 };
    const made = withRecording(song, piano, rec, 4)!;
    const at = made.song.tracks.findIndex((t) => t.id === made.trackId);
    const source = made.song.tracks[at - 1];
    const track = made.song.tracks[at];
    expect(source.id === piano && source.mute).toBe(true);
    expect(track.kind === "audio" && track.name === "Piano (recording)" && track.colour === source.colour && track.reverb === 0 && track.echo === 0).toBe(true);
    const clip = made.song.clips.find((c) => c.id === made.clipId)!;
    expect(clip.kind === "audio" && clip.start === 4 && clip.audioId === "sound-2" && clip.gain === RECORDING_GAIN).toBe(true);
    expect(made.song.audio.some((a) => a.id === "sound-2")).toBe(true);
    // The notes are still there to go back to.
    expect(made.song.clips.filter((c) => c.trackId === piano).length).toBe(1);
  });
});
