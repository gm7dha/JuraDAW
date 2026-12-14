/**
 * The song starter's window: pick a style, a key, bright or sad, and how long, listen to its chorus, and get a whole
 * first draft of a song — drums, bass, chords and a tune in named sections — to change as you like.
 */
import { useEffect, useMemo, useRef, useState } from "react";

import { instrumentById } from "../audio/instruments";
import { cleanStarter, KEYS, moodCanChange, STARTER_LENGTHS, STARTER_STYLES, starterName, starterSong, starterStyle, type StarterChoices } from "../library";
import { DEFAULT_NAME } from "../model/document";
import { useStore } from "../model/store";
import type { Song } from "../model/types";
import { playPreview } from "./engineApp";
import { Icons } from "./icons";
import { Modal } from "./Modal";

/** Just the first chorus of a draft, moved to the start: what Listen plays. */
function chorusOf(song: Song): Song {
  const chorus = song.sections?.find((x) => x.name === "Chorus");
  if (!chorus) return song;
  const clips = song.clips.filter((c) => c.name === "Chorus").map((c) => ({ ...c, start: c.start - chorus.beat }));
  return { ...song, clips, sections: undefined, loop: { on: false, start: 0, end: 16 } };
}

export function StarterDialog() {
  const closeDialog = useStore((s) => s.closeDialog);
  const hasTracks = useStore((s) => s.history.present.tracks.length > 0);
  const [choices, setChoices] = useState<StarterChoices>(() => cleanStarter({}));
  const [listening, setListening] = useState(false);
  const stop = useRef<(() => void) | null>(null);
  const style = starterStyle(choices.style);
  const draft = useMemo(() => starterSong(choices), [choices]);

  const stopListening = () => {
    stop.current?.();
    stop.current = null;
  };
  useEffect(() => stopListening, []);
  const choose = (patch: Partial<StarterChoices>) => {
    stopListening();
    setChoices(cleanStarter({ ...choices, ...patch, ...(patch.style ? { scale: starterStyle(patch.style).scale } : {}) }));
  };
  const listen = () => {
    if (listening) return stopListening();
    setListening(true);
    stop.current = playPreview(chorusOf(draft), () => setListening(false));
  };
  const make = () => {
    stopListening();
    const st = useStore.getState();
    const name = st.history.present.name;
    st.startSong(starterSong(choices, name && name !== DEFAULT_NAME ? name : starterName(choices)));
    st.closeDialog();
    st.toast("Here's your song! Press Play to hear it. Change anything you like — double-click a clip to edit its notes, or right-click a section to repeat or delete it.", "success");
  };

  const instruments = draft.tracks.map((t) => instrumentById(t.instrument).name.toLowerCase()).join(", ");
  return (
    <Modal
      title="Start a song from an idea"
      onClose={closeDialog}
      width={760}
      footer={
        <>
          <button type="button" className={`text-button${listening ? " active" : ""}`} onClick={listen} aria-pressed={listening} style={{ marginRight: "auto" }} title="Hear the chorus of this song before making it">
            {listening ? <Icons.Stop size={16} /> : <Icons.Play size={16} />} {listening ? "Stop" : "Listen to the chorus"}
          </button>
          <button type="button" className="text-button" onClick={closeDialog}>
            Cancel
          </button>
          <button type="button" className="primary-button" onClick={make}>
            Make the song
          </button>
        </>
      }
    >
      <p className="small">Pick a style and you'll get a whole first draft — drums, bass, chords and a tune, laid out as intro, verses and choruses. Then make it yours: change the notes, the instruments, the order, anything.</p>
      <div className="library-grid starter-styles" role="radiogroup" aria-label="Style">
        {STARTER_STYLES.map((s) => (
          <button key={s.id} type="button" role="radio" aria-checked={s.id === choices.style} className={`library-card${s.id === choices.style ? " active" : ""}`} onClick={() => choose({ style: s.id })}>
            <span className="library-card-text">
              <b>{s.name}</b>
              <span className="muted small">{s.description}</span>
              <span className="muted small">{s.bpm} beats a minute</span>
            </span>
          </button>
        ))}
      </div>
      <div className="starter-choices">
        <label className="field">
          <span>Key</span>
          <select value={choices.key} onChange={(e) => choose({ key: e.target.value })}>
            {KEYS.map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Mood</span>
          <select value={choices.scale} disabled={!moodCanChange(style)} onChange={(e) => choose({ scale: e.target.value === "minor" ? "minor" : "major" })} title={moodCanChange(style) ? undefined : `${style.name}'s chords only come in minor`}>
            <option value="major">Bright (major)</option>
            <option value="minor">Sad (minor)</option>
          </select>
        </label>
        <label className="field">
          <span>Length</span>
          <select value={choices.length} onChange={(e) => choose({ length: e.target.value as StarterChoices["length"] })}>
            {STARTER_LENGTHS.map((l) => (
              <option key={l.value} value={l.value}>
                {l.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="muted small">
        {draft.sections?.map((x) => x.name).join(" → ")} · played by {instruments}.
        {hasTracks ? " This takes the place of the song that's open — Undo brings it back." : ""}
      </p>
    </Modal>
  );
}
