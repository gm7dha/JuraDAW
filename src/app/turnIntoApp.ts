/**
 * The app's side of turning things into other things (the song's side is src/model/turnInto.ts):
 *  - "Turn the tune into notes": the tune hummed, sung or whistled in a sound clip, as notes on a new track;
 *  - "Turn into a recording": a track mixed down to a sound clip on a new sound track, the track itself muted.
 * Each is one undo step with a message.
 */
import { getEngine } from "../audio/engine";
import { heardNotes, hummedNotes, monoOf, MOST_HUM_SECONDS, pitchLooks } from "../model/hum";
import { useStore } from "../model/store";
import { recordingPlan, withHummedTrack, withRecording } from "../model/turnInto";
import { soundsChanged } from "./engineApp";

/** Let the page draw (a message saying what's happening) before a long piece of work. */
const nextFrame = () => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done, 0)));

/** Listen for a tune in a sound clip and put its notes on a new track after the clip's, with the note editor open. */
export async function humIntoNotes(clipId: string): Promise<boolean> {
  const s = useStore.getState();
  const song = s.history.present;
  const clip = song.clips.find((c) => c.id === clipId);
  if (!clip || clip.kind !== "audio") return false;
  const sound = getEngine().audioSamples(clip.audioId);
  if (!sound) {
    s.toast(`The sound of ${clip.name} hasn't loaded yet. Try again in a moment.`, "error");
    return false;
  }
  s.toast(`Listening for the tune in ${clip.name}…`, "info");
  await nextFrame();
  // Just the part the clip plays (backwards if it's reversed), and at most a few minutes of it.
  const from = Math.max(0, Math.floor(clip.offset * sound.sampleRate));
  const to = Math.min(sound.channels[0].length, Math.floor((clip.offset + Math.min(clip.duration, MOST_HUM_SECONDS)) * sound.sampleRate));
  let samples = monoOf(sound.channels.map((c) => c.subarray(from, to)));
  if (clip.reverse) samples = samples.slice().reverse();
  const now = useStore.getState();
  const current = now.history.present;
  const notes = hummedNotes(heardNotes(pitchLooks(samples, sound.sampleRate)), current.bpm, { key: current.key });
  if (!notes.length) {
    now.toast(`Couldn't hear a tune in ${clip.name}. It works best with one voice (or a whistle) singing one note at a time, clearly, without music behind it.`, "info");
    return false;
  }
  const made = withHummedTrack(current, clipId, notes);
  if (!made) {
    now.toast("There's no room for another track (a song can have 32).", "error");
    return false;
  }
  now.commit(made.song);
  now.selectTrack(made.trackId);
  now.editClip(made.clipId);
  now.toast(`Heard ${notes.length} note${notes.length === 1 ? "" : "s"} and put them on a new piano track. Pick any instrument for it, and tidy the notes in the editor if one came out wrong.`, "success");
  return true;
}

/** Mix a track down to a recording on a new sound track straight after it, and mute the track itself. */
export async function recordTrack(trackId: string): Promise<boolean> {
  const s = useStore.getState();
  const song = s.history.present;
  const track = song.tracks.find((t) => t.id === trackId);
  const plan = recordingPlan(song, trackId);
  if (!track || !plan) {
    s.toast("There's nothing on this track to turn into a recording yet.", "info");
    return false;
  }
  s.toast(`Making a recording of ${track.name}…`, "info");
  try {
    const engine = getEngine();
    const wav = await engine.renderWav(plan.song, { fromBeat: plan.from, toBeat: plan.to });
    const info = await engine.importAudio(wav, `${track.name} (recording)`);
    const now = useStore.getState();
    const made = withRecording(now.history.present, trackId, info, plan.from);
    if (!made) {
      now.toast("There's no room for another track (a song can have 32).", "error");
      return false;
    }
    now.commit(made.song);
    now.selectTrack(made.trackId);
    soundsChanged();
    now.toast(`Made a recording of ${track.name} on a new sound track, and muted the original (its notes are still there). Now you can reverse it, chop it onto the keys, or cut it up like any recording.`, "success");
    return true;
  } catch (e) {
    useStore.getState().toast(e instanceof Error && e.message ? e.message : `Couldn't make a recording of ${track.name}.`, "error");
    return false;
  }
}
