/**
 * The side panel, as JuraCUT's: the settings of what's selected. A clip's
 * settings when clips are selected (name, start, length, its own volume,
 * fades and filter sweep; Repeat, Split, Delete), then the selected track's
 * (name, colour, volume, left or right, reverb, echo, its own effects —
 * drive, crush, filter, wobble, pump — and the instrument); with nothing
 * selected, the song's own settings and a tip.
 */
import { useEffect, useMemo, useState } from "react";

import { INSTRUMENTS, instrumentById } from "../audio/instruments";
import { AUTO_NAMES, AUTO_PARAMS, lineOf } from "../model/automation";
import * as edits from "../model/edits";
import { finishOf } from "../model/songParts";
import { SAMPLER_INSTRUMENT, SLICE_BASE, SLICE_CHOICES, wholeSample } from "../model/sampler";
import { CUSTOM_INSTRUMENT, DEFAULT_SOUND, SOUND_PRESETS, SOUND_WAVES, sameSound, soundOf } from "../model/sound";
import { ARP_RATES, ARP_STYLES, DEFAULT_ARP, HARMONY_STYLES, WOBBLE_RATES, wobbleRateWords, arpRateWords, clipFades, clipGain, cutoffHz, effectsOf, filterIsOn, hzText, toneWords } from "../model/shaping";
import { useStore } from "../model/store";
import { pitchName } from "../model/time";
import { MAX_BPM, MIN_BPM, MIN_LENGTH, TRACK_COLOURS, type Clip, type CustomSound, type HarmonyStyle, type Song, type Track } from "../model/types";
import { hear, peaksOf, playheadBeat, useAudioVersion } from "./engineApp";
import { Icons, MarkupIcon } from "./icons";
import { panWords } from "./Mixer";
import { KeyPicker } from "./PianoRoll";
import { NumberBox } from "./NumberBox";
import { Slider } from "./Slider";
import { barBeat, barsAndBeats, clipBeats, lengthWords, withTrack } from "./songUi";
import { TrackIcon } from "./TrackHeader";
import { humIntoNotes, recordTrack } from "./turnIntoApp";
import { recordingPlan } from "../model/turnInto";

const percent = (v: number) => `${Math.round(v * 100)}%`;

export function SidePanel() {
  const song = useStore((s) => s.history.present);
  const selectedTrackId = useStore((s) => s.selectedTrackId);
  const selectedClipIds = useStore((s) => s.selectedClipIds);
  const track = song.tracks.find((t) => t.id === selectedTrackId);
  const clips = useMemo(() => song.clips.filter((c) => selectedClipIds.includes(c.id)), [song.clips, selectedClipIds]);

  return (
    <aside className="side-panel" aria-label="Settings of what's selected">
      <section className="panel-section properties">
        {clips.length > 0 && <ClipSettings song={song} clips={clips} />}
        {track && <TrackSettings song={song} track={track} />}
        {!track && clips.length === 0 && <SongSettings song={song} />}
      </section>
    </aside>
  );
}

/** A name in a box that's saved on Enter or when the box is left. */
function NameBox({ value, label, onRename }: { value: string; label: string; onRename: (name: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <input
      className="name-box"
      value={text}
      aria-label={label}
      title="Click to rename"
      maxLength={60}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => (text.trim() && text.trim() !== value ? onRename(text.trim()) : setText(value))}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") {
          setText(value);
          (e.target as HTMLInputElement).blur();
        }
      }}
    />
  );
}

/** A labelled slider row with its value in words. */
function SliderRow({ label, value, words, ...rest }: { label: string; value: number; words: string } & Omit<Parameters<typeof Slider>[0], "label" | "value">) {
  return (
    <label className="slider-row">
      <span className="slider-row-label">
        {label} <span className="muted">{words}</span>
      </span>
      <Slider label={label} value={value} {...rest} />
    </label>
  );
}

function ClipSettings({ song, clips }: { song: Song; clips: Clip[] }) {
  const s = useStore.getState;
  const one = clips.length === 1 ? clips[0] : null;
  const bpb = song.beatsPerBar;
  const at = playheadBeat();
  const splittable = clips.some((c) => at > c.start + 1e-6 && at < c.start + clipBeats(c, song.bpm) - 1e-6);
  const midi = clips.filter((c) => c.kind === "midi");
  const joinable = midi.length >= 2 && midi.length === clips.length && midi.every((c) => c.trackId === midi[0].trackId);
  const startAt = barsAndBeats(one?.start ?? 0, bpb);
  const lengthOf = barsAndBeats(one?.kind === "midi" ? one.length : 0, bpb);
  return (
    <>
      <h3>{one ? "Clip" : `${clips.length} clips`}</h3>
      {one ? (
        <>
          <NameBox value={one.name} label="Clip name" onRename={(name) => s().updateClip(one.id, { name })} />
          {/* Whole numbers, as the ruler counts them: bar and beat (never "bar 1.667"). */}
          <div className="field-label">Starts at</div>
          <div className="field-row">
            <NumberBox label="Bar" value={startAt.bars + 1} min={1} step={1} title="Which bar the clip starts in, as the ruler counts them" onCommit={(v) => s().updateClip(one.id, { start: Math.max(0, (Math.round(v) - 1) * bpb + startAt.beats) })} />
            <NumberBox label="Beat" value={startAt.beats + 1} min={1} max={bpb + 0.999} step={1} title="Which beat of that bar (1 is the bar line; 2.5 is halfway between beats 2 and 3)" onCommit={(v) => s().updateClip(one.id, { start: Math.max(0, startAt.bars * bpb + (v - 1)) })} />
          </div>
          <div className="field-label">Length</div>
          {one.kind === "midi" ? (
            <div className="field-row">
              <NumberBox label="Bars" value={lengthOf.bars} min={0} step={1} title="How many whole bars long the clip is" onCommit={(v) => s().updateClip(one.id, { length: Math.max(MIN_LENGTH, Math.round(v) * bpb + lengthOf.beats) })} />
              <NumberBox label="Beats" value={lengthOf.beats} min={0} max={bpb - 0.001} step={1} title="…and how many beats more" onCommit={(v) => s().updateClip(one.id, { length: Math.max(MIN_LENGTH, lengthOf.bars * bpb + v) })} />
            </div>
          ) : (
            <div className="field-row">
              <NumberBox
                label="Seconds"
                value={one.duration}
                unit="s"
                min={0.05}
                max={Math.max(0.05, (song.audio.find((a) => a.id === one.audioId)?.seconds ?? one.offset + one.duration) - one.offset)}
                step={1}
                title="How much of the recording plays, in seconds"
                onCommit={(v) => s().updateClip(one.id, { duration: v })}
              />
            </div>
          )}
          <p className="panel-hint">
            Bar {barBeat(one.start, bpb).text}, {lengthWords(clipBeats(one, song.bpm), bpb)} long{one.kind === "midi" ? ` · ${one.notes.length} ${one.notes.length === 1 ? "note" : "notes"}` : " · a recording (it plays at its own speed whatever the tempo)"}.
          </p>
          <ClipShape song={song} clip={one} />
          {one.kind === "midi" && (
            <button type="button" className="text-button wide-button" onClick={() => s().editClip(one.id)} title="Open this clip's notes in the editor along the bottom (or double-click the clip)">
              <Icons.Editor size={18} /> Edit notes
            </button>
          )}
          {one.kind === "audio" && (
            <button type="button" className="text-button wide-button" onClick={() => void humIntoNotes(one.id)} title="Hum, sing or whistle a tune into the microphone, then press this: the tune becomes notes on a new track, to play on any instrument">
              <Icons.Editor size={18} /> Turn the tune into notes
            </button>
          )}
        </>
      ) : (
        <p className="panel-hint">Drag them to move them together. The buttons below act on all of them.</p>
      )}
      <div className="icon-row">
        <button type="button" className="text-button small-button" onClick={() => s().repeatSelectedClips(1)} title="Repeat: put a copy straight after (so it plays twice)">
          <Icons.Repeat size={16} /> Repeat
        </button>
        <button type="button" className="text-button small-button" onClick={() => s().repeatSelectedClips(3)} title="Repeat three more times (so it plays four times)">
          ×4
        </button>
        <button
          type="button"
          className="text-button small-button"
          disabled={!splittable}
          onClick={() => {
            for (const c of clips) s().splitClip(c.id, playheadBeat());
          }}
          title={splittable ? "Split in two at the play position" : "Put the play position inside the clip first (click the ruler above it)"}
        >
          <Icons.Scissors size={16} /> Split
        </button>
        {joinable && (
          <button type="button" className="text-button small-button" onClick={() => s().joinSelectedClips()} title="Join these clips into one">
            Join
          </button>
        )}
        <button type="button" className="text-button small-button" onClick={() => s().removeClips(clips.map((c) => c.id))} title="Delete (Delete key)" aria-label="Delete the selected clips">
          <Icons.Trash size={16} /> Delete
        </button>
      </div>
    </>
  );
}

/** A clip's own loudness — its volume, a swell in, a dying away — and its filter sweep. */
function ClipShape({ song, clip }: { song: Song; clip: Clip }) {
  const length = clipBeats(clip, song.bpm);
  const fades = clipFades(clip, length);
  const beatsWords = (beats: number) => (beats > 0 ? lengthWords(beats, song.beatsPerBar) : "none");
  const sweep = clip.sweep;
  const track = song.tracks.find((t) => t.id === clip.trackId);
  const rest = track ? effectsOf(track).filter.cutoff : 1;
  const place = (v: number) => hzText(cutoffHz(v));
  return (
    <>
      <SliderRow
        label="Clip volume"
        words={percent(clipGain(clip))}
        value={clipGain(clip)}
        min={0}
        max={2}
        step={0.01}
        usual={1}
        title={`How loud this clip is: 100% is as ${clip.kind === "audio" ? "recorded" : "played"} (double-click to go back to it)`}
        make={(sg, v) => edits.updateClip(sg, clip.id, { gain: v })}
      />
      <SliderRow
        label="Fade in"
        words={beatsWords(fades.fadeIn)}
        value={fades.fadeIn}
        min={0}
        max={length}
        step={0.25}
        usual={0}
        title="Swell in from silence over this long at the clip's start, rather than switching on (double-click for none)"
        make={(sg, v) => edits.updateClip(sg, clip.id, { fadeIn: v, fadeOut: Math.min(fades.fadeOut, length - v) })}
      />
      <SliderRow
        label="Fade out"
        words={beatsWords(fades.fadeOut)}
        value={fades.fadeOut}
        min={0}
        max={length}
        step={0.25}
        usual={0}
        title="Die away to silence over this long at the clip's end (double-click for none)"
        make={(sg, v) => edits.updateClip(sg, clip.id, { fadeOut: v, fadeIn: Math.min(fades.fadeIn, length - v) })}
      />
      {clip.kind === "audio" && (
        <label className="check-row" title="Play this clip backwards">
          <input
            type="checkbox"
            checked={!!clip.reverse}
            onChange={(e) => {
              useStore.getState().updateClip(clip.id, { reverse: e.target.checked });
              e.currentTarget.blur();
            }}
          />
          Play backwards
        </label>
      )}
      <label className="check-row" title="Move the track's filter from one place to another while this clip plays: opening up for a build, or closing down">
        <input
          type="checkbox"
          checked={!!sweep}
          onChange={(e) => {
            useStore.getState().updateClip(clip.id, { sweep: e.target.checked ? { from: 0.3, to: Math.max(rest, 0.9) } : null });
            // Let go of the focus, so Space plays rather than unticking the box.
            e.currentTarget.blur();
          }}
        />
        Sweep the filter over this clip
      </label>
      {sweep && (
        <>
          <SliderRow label="From" words={place(sweep.from)} value={sweep.from} title="Where the filter is when the clip starts (low = muffled, high = open)" make={(sg, v) => edits.updateClip(sg, clip.id, { sweep: { from: v, to: sweep.to } })} />
          <SliderRow label="To" words={place(sweep.to)} value={sweep.to} title="Where the filter has got to when the clip ends" make={(sg, v) => edits.updateClip(sg, clip.id, { sweep: { from: sweep.from, to: v } })} />
        </>
      )}
    </>
  );
}

/** The track's own effects, in the order the sound goes through them. */
function TrackEffects({ track }: { track: Track }) {
  const e = effectsOf(track);
  const off = e.filter.kind === "low" ? 1 : e.filter.kind === "high" ? 0 : 0.5;
  const amount = (v: number) => (v > 0 ? percent(v) : "off");
  return (
    <>
      <div className="field-label">
        Effects <span className="muted">— this track's own</span>
      </div>
      <SliderRow label="Drive" words={amount(e.drive)} value={e.drive} usual={0} title="Warmth, then grit, then fuzz (double-click for off)" make={(sg, v) => edits.updateTrack(sg, track.id, { drive: v })} />
      <SliderRow label="Crush" words={amount(e.crush)} value={e.crush} usual={0} title="The rough, lo-fi sound of an old sampler or games console (double-click for off)" make={(sg, v) => edits.updateTrack(sg, track.id, { crush: v })} />
      <SliderRow label="Bass" words={toneWords(e.lows)} value={e.lows} min={-1} max={1} step={0.05} usual={0} title="More or less of the low end: boom and warmth (double-click for no change)" make={(sg, v) => edits.updateTrack(sg, track.id, { lows: Math.abs(v) < 0.03 ? 0 : v })} />
      <SliderRow label="Treble" words={toneWords(e.highs)} value={e.highs} min={-1} max={1} step={0.05} usual={0} title="More or less of the top end: brightness and air (double-click for no change)" make={(sg, v) => edits.updateTrack(sg, track.id, { highs: Math.abs(v) < 0.03 ? 0 : v })} />
      <div className="segmented three filter-kind" role="radiogroup" aria-label="What the filter takes away">
        {(["low", "high", "band"] as const).map((kind) => (
          <button
            key={kind}
            type="button"
            role="radio"
            aria-checked={e.filter.kind === kind}
            className={e.filter.kind === kind ? "selected" : ""}
            title={FILTER_KIND_HINTS[kind]}
            onClick={() => useStore.getState().updateTrack(track.id, { filter: { kind, cutoff: kind === "low" ? 1 : kind === "high" ? 0 : 0.5 } })}
          >
            {FILTER_KIND_WORDS[kind]}
          </button>
        ))}
      </div>
      <SliderRow
        label="Filter"
        words={e.filter.kind === "band" ? `keeps around ${hzText(cutoffHz(e.filter.cutoff))}` : filterIsOn(e.filter) ? `cuts ${e.filter.kind === "low" ? "above" : "below"} ${hzText(cutoffHz(e.filter.cutoff))}` : "off"}
        value={e.filter.cutoff}
        usual={off}
        title={e.filter.kind === "band" ? "Which slice of the sound is kept: low for a boomy slice, high for a tinny one (double-click for the middle)" : `Where the filter cuts: slide ${e.filter.kind === "low" ? "down" : "up"} to take more away (double-click for off)`}
        make={(sg, v) => edits.updateTrack(sg, track.id, { filter: { cutoff: v } })}
      />
      <SliderRow label="Filter ring" words={amount(e.filter.resonance)} value={e.filter.resonance} usual={0} title="A ringing edge where the filter cuts (resonance): a little adds bite, a lot whistles" make={(sg, v) => edits.updateTrack(sg, track.id, { filter: { resonance: v } })} />
      <FilterWobbleSettings track={track} />
      <SliderRow label="Wobble" words={amount(e.chorus)} value={e.chorus} usual={0} title="A slow drift in pitch that widens and thickens the sound, like a worn tape (double-click for off)" make={(sg, v) => edits.updateTrack(sg, track.id, { chorus: v })} />
      <SliderRow label="Pump" words={amount(e.pump)} value={e.pump} usual={0} title="Dips the volume on every beat and lets it swell back, as dance music does (double-click for off)" make={(sg, v) => edits.updateTrack(sg, track.id, { pump: v })} />
      <SliderRow label="Chop" words={amount(e.chop)} value={e.chop} usual={0} title="Cuts the sound into sixteenth notes: a gentle flutter, or hard stutters when turned right up (double-click for off)" make={(sg, v) => edits.updateTrack(sg, track.id, { chop: v })} />
      <SliderRow label="Swirl" words={amount(e.swirl)} value={e.swirl} usual={0} title="A slow, sweeping, hollow whoosh, like a jet passing (a phaser) (double-click for off)" make={(sg, v) => edits.updateTrack(sg, track.id, { swirl: v })} />
      <SliderRow label="Squeeze" words={amount(e.squeeze)} value={e.squeeze} usual={0} title="Evens out the loud and quiet parts so the track sits steady and punchy (a compressor) (double-click for off)" make={(sg, v) => edits.updateTrack(sg, track.id, { squeeze: v })} />
      <SliderRow label="Sway" words={amount(e.sway)} value={e.sway} usual={0} title="The sound swings from left to right and back, in time with the song — try it with headphones (double-click for off)" make={(sg, v) => edits.updateTrack(sg, track.id, { sway: v })} />
      {track.kind === "instrument" && (
        <SliderRow label="Swing" words={amount(e.swing)} value={e.swing} usual={0} title="Notes on the off-beats come a little late, for a shuffle or a groove; right up is a full triplet feel (double-click for straight)" make={(sg, v) => edits.updateTrack(sg, track.id, { swing: v })} />
      )}
      {track.kind === "instrument" && <ArpSettings track={track} />}
    </>
  );
}

const FILTER_KIND_WORDS = { low: "Cut top", high: "Cut bottom", band: "Keep middle" } as const;
const FILTER_KIND_HINTS = {
  low: "The filter takes away the top of the sound: muffled, underwater (a low-pass filter)",
  high: "The filter takes away the bottom of the sound: thin and light (a high-pass filter)",
  band: "The filter keeps only a slice of the sound: like a telephone or a small radio (a band-pass filter)",
} as const;

/** The filter wobble: the filter opening and closing in time with the song. */
function FilterWobbleSettings({ track }: { track: Track }) {
  const s = useStore.getState;
  const wobble = track.filterWobble;
  return (
    <>
      <label className="check-row" title="The filter opens and closes in time with the song: the wub-wub of dubstep, or a gentle throb when slow">
        <input
          type="checkbox"
          checked={!!wobble}
          onChange={(e) => {
            s().updateTrack(track.id, { filterWobble: e.target.checked ? { rate: 0.5, depth: 0.6 } : null });
            e.currentTarget.blur();
          }}
        />
        <span>
          Filter wobble <span className="muted">— opens and closes in time</span>
        </span>
      </label>
      {wobble && (
        <>
          <label className="field">
            <span className="field-label">How often</span>
            <select value={String(wobble.rate)} onChange={(e) => s().updateTrack(track.id, { filterWobble: { rate: Number(e.target.value) } })} aria-label="How often the filter wobbles">
              {WOBBLE_RATES.map((rate) => (
                <option key={rate} value={String(rate)}>
                  {wobbleRateWords(rate)[0].toUpperCase() + wobbleRateWords(rate).slice(1)}
                </option>
              ))}
            </select>
          </label>
          <SliderRow label="How far" words={percent(wobble.depth)} value={wobble.depth} min={0.05} usual={0.6} title="How far the filter closes on each wobble (double-click for the usual 60%)" make={(sg, v) => edits.updateTrack(sg, track.id, { filterWobble: { depth: v } })} />
        </>
      )}
    </>
  );
}

/** The arpeggiator: chords held on the track played one note at a time. */
function ArpSettings({ track }: { track: Track }) {
  const s = useStore.getState;
  const arp = track.arp;
  return (
    <>
      <label className="check-row" title="Play the chords on this track one note at a time, in a pattern, instead of all together">
        <input
          type="checkbox"
          checked={!!arp}
          onChange={(e) => {
            s().updateTrack(track.id, { arp: e.target.checked ? DEFAULT_ARP : null });
            e.currentTarget.blur();
          }}
        />
        <span>
          Arpeggiator <span className="muted">— chords one note at a time</span>
        </span>
      </label>
      {arp && (
        <>
          <div className="segmented four arp-style" role="radiogroup" aria-label="Arpeggiator pattern">
            {ARP_STYLES.map((style) => (
              <button key={style} type="button" role="radio" aria-checked={arp.style === style} className={arp.style === style ? "selected" : ""} onClick={() => s().updateTrack(track.id, { arp: { style } })} title={ARP_STYLE_HINTS[style]}>
                {ARP_STYLE_WORDS[style]}
              </button>
            ))}
          </div>
          <div className="field-row">
            <label className="field">
              <span className="field-label">Speed</span>
              <select value={String(arp.rate)} onChange={(e) => s().updateTrack(track.id, { arp: { rate: Number(e.target.value) } })} aria-label="Arpeggiator speed">
                {ARP_RATES.map((rate) => (
                  <option key={rate} value={String(rate)}>
                    {arpRateWords(rate)[0].toUpperCase() + arpRateWords(rate).slice(1)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">Octaves</span>
              <select value={String(arp.octaves)} onChange={(e) => s().updateTrack(track.id, { arp: { octaves: Number(e.target.value) } })} aria-label="Arpeggiator octaves">
                {[1, 2, 3].map((o) => (
                  <option key={o} value={String(o)}>
                    {o}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="panel-hint">Hold chords in a clip: they play as a running pattern. The notes you see stay as you wrote them.</p>
        </>
      )}
    </>
  );
}

function HarmonySettings({ track }: { track: Track }) {
  const s = useStore.getState;
  const harmony = track.harmony;
  return (
    <>
      <label className="check-row" title="Add voices at other pitches that sing (or play) along with this track — lovely on a recorded voice">
        <input
          type="checkbox"
          checked={!!harmony}
          onChange={(e) => {
            s().updateTrack(track.id, { harmony: e.target.checked ? { style: "below", amount: 0.6 } : null });
            e.currentTarget.blur();
          }}
        />
        <span>
          Harmoniser <span className="muted">— extra voices along with it</span>
        </span>
      </label>
      {harmony && (
        <>
          <label className="field">
            <span className="field-label">Voices</span>
            <select value={harmony.style} onChange={(e) => s().updateTrack(track.id, { harmony: { style: e.target.value as HarmonyStyle } })} aria-label="Which voices the harmoniser adds" title={HARMONY_STYLES.find((h) => h.style === harmony.style)?.hint}>
              {HARMONY_STYLES.map((h) => (
                <option key={h.style} value={h.style} title={h.hint}>
                  {h.name}
                </option>
              ))}
            </select>
          </label>
          <SliderRow label="Voices' volume" words={percent(harmony.amount)} value={harmony.amount} min={0.05} usual={0.6} title="How loud the added voices are (double-click for the usual 60%)" make={(sg, v) => edits.updateTrack(sg, track.id, { harmony: { amount: v } })} />
          <p className="panel-hint">{HARMONY_STYLES.find((h) => h.style === harmony.style)?.hint}. The voices keep a fixed distance from the sound, so a chord may not suit every note of a tune.</p>
        </>
      )}
    </>
  );
}

const ARP_STYLE_WORDS: Record<(typeof ARP_STYLES)[number], string> = { up: "Up", down: "Down", updown: "Up & down", random: "Random" };
const ARP_STYLE_HINTS: Record<(typeof ARP_STYLES)[number], string> = {
  up: "From the lowest note of the chord to the highest, round and round",
  down: "From the highest note to the lowest",
  updown: "Up, then back down again",
  random: "The chord's notes in a jumbled order (the same jumble every time it plays)",
};

function TrackSettings({ song, track }: { song: Song; track: Track }) {
  const s = useStore.getState;
  const index = song.tracks.findIndex((t) => t.id === track.id);
  const groups = useMemo(() => {
    const out: { group: string; instruments: typeof INSTRUMENTS }[] = [];
    for (const i of INSTRUMENTS) {
      const g = out.find((x) => x.group === i.group);
      if (g) g.instruments.push(i);
      else out.push({ group: i.group, instruments: [i] });
    }
    return out;
  }, []);
  return (
    <>
      <h3>
        Track <span className="count">{index + 1} of {song.tracks.length}</span>
      </h3>
      <div className="track-title">
        <span className="track-icon" style={{ color: track.colour }}>
          <TrackIcon track={track} size={24} />
        </span>
        <NameBox value={track.name} label="Track name" onRename={(name) => s().updateTrack(track.id, { name })} />
      </div>
      <div className="swatches" role="radiogroup" aria-label="Track colour">
        {TRACK_COLOURS.map((c) => (
          <button key={c} type="button" role="radio" aria-checked={track.colour === c} aria-label={`Colour ${TRACK_COLOURS.indexOf(c) + 1}`} title="Track colour" className={`swatch${track.colour === c ? " selected" : ""}`} style={{ background: c }} onClick={() => s().updateTrack(track.id, { colour: c })} />
        ))}
      </div>

      <SliderRow label="Volume" words={percent(track.volume)} value={track.volume} usual={0.8} title="How loud this track is (double-click for the usual 80%)" make={(sg, v) => withTrack(sg, track.id, { volume: v })} />
      <SliderRow label="Left or right" words={panWords(track.pan)} value={track.pan} min={-1} max={1} step={0.02} usual={0} title="Where the track sits between the left and right speakers (double-click for the middle)" make={(sg, v) => withTrack(sg, track.id, { pan: Math.abs(v) < 0.04 ? 0 : v })} />
      <SliderRow label="Reverb" words={percent(track.reverb)} value={track.reverb} usual={0} title="The sound of a room round this track" make={(sg, v) => withTrack(sg, track.id, { reverb: v })} />
      <SliderRow label="Echo" words={percent(track.echo)} value={track.echo} usual={0} title="Repeats that fade away" make={(sg, v) => withTrack(sg, track.id, { echo: v })} />
      <TrackEffects track={track} />
      <HarmonySettings track={track} />
      <div className="field-label">Automation</div>
      <p className="panel-hint">
        {(() => {
          const drawn = AUTO_PARAMS.filter((p) => lineOf(track, p)).map((p) => AUTO_NAMES[p].toLowerCase());
          return drawn.length ? `This track has a line for its ${drawn.join(" and ")}: it changes as the song plays.` : "Draw lines over the song that change this track's volume, filter or left–right as it plays.";
        })()}
      </p>
      <button type="button" className="text-button small-button" onClick={() => s().setBottomPanel("automation")} title="Open the Automation tab under the tracks to draw lines for this track">
        <Icons.Automation size={16} /> Draw automation
      </button>

      {track.kind === "instrument" ? (
        <>
          <div className="field-label">
            Instrument <span className="muted">— {instrumentById(track.instrument).name}. Click one to hear it.</span>
          </div>
          {track.instrument === CUSTOM_INSTRUMENT && <CustomSoundSettings track={track} />}
          {track.instrument === SAMPLER_INSTRUMENT && <SamplerSettings song={song} track={track} />}
          {groups.map((g) => (
            <div key={g.group}>
              <h4 className="library-group">{g.group}</h4>
              <div className="instrument-grid">
                {g.instruments.map((i) => (
                  <button
                    key={i.id}
                    type="button"
                    className={`instrument-card${track.instrument === i.id ? " selected" : ""}`}
                    aria-pressed={track.instrument === i.id}
                    title={`${i.name} — click to use it and hear a note`}
                    onClick={() => {
                      if (track.instrument !== i.id) s().updateTrack(track.id, { instrument: i.id });
                      // Hear it once the engine has the change.
                      window.setTimeout(() => hear(track.id, i.kind === "drums" ? 36 : i.group === "Bass" ? 36 : 60, 100, 0.6), 30);
                    }}
                  >
                    <MarkupIcon markup={i.icon} size={26} />
                    <span>{i.name}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </>
      ) : (
        <p className="panel-hint">A sound track holds recordings and sound files. Press Record (R) to record onto it with the microphone, or use Import in the top bar.</p>
      )}

      <div className="field-label">This track</div>
      <div className="icon-row">
        <button type="button" className="icon-button" onClick={() => s().moveTrack(track.id, -1)} disabled={index <= 0} title="Move this track up" aria-label="Move track up">
          <Icons.Up size={16} />
        </button>
        <button type="button" className="icon-button" onClick={() => s().moveTrack(track.id, 1)} disabled={index >= song.tracks.length - 1} title="Move this track down" aria-label="Move track down">
          <Icons.Down size={16} />
        </button>
        <button type="button" className="text-button small-button" onClick={() => s().duplicateTrack(track.id)} title="Make a copy of this track and its clips">
          <Icons.Duplicate size={16} /> Duplicate
        </button>
        <button type="button" className="text-button small-button" onClick={() => void recordTrack(track.id)} disabled={!recordingPlan(song, track.id)} title="Turn into a recording: mix this track down to a sound clip on a new sound track (and mute this one), so it can be reversed, chopped or cut like any recording">
          <Icons.Record size={16} /> Record it
        </button>
        <button type="button" className="text-button small-button" onClick={() => s().removeTrack(track.id)} title="Delete this track and its clips (Undo brings it back)">
          <Icons.Trash size={16} /> Delete
        </button>
      </div>
    </>
  );
}

/** The sampler: which sound it plays, the part of it, and whether it's played on the keys or chopped into slices. */
function SamplerSettings({ song, track }: { song: Song; track: Track }) {
  const s = useStore.getState;
  const sample = track.sample;
  const info = sample ? song.audio.find((a) => a.id === sample.audioId) : undefined;
  const version = useAudioVersion();
  const picture = useMemo(() => {
    if (!sample) return null;
    const peaks = peaksOf(sample.audioId, 160, sample.start, sample.end);
    if (!peaks) return null;
    let top = "";
    let bottom = "";
    peaks.forEach((p, i) => {
      const v = Math.max(0.02, Math.min(1, p));
      top += `${i ? "L" : "M"}${i} ${(1 - v).toFixed(3)}`;
      bottom = `L${i} ${(1 + v).toFixed(3)}${bottom}`;
    });
    return `${top}${bottom}Z`;
    // `version`: drawn again once the sound has loaded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sample, version]);
  const play = (pitch: number) => window.setTimeout(() => hear(track.id, pitch, 100, 0.8), 30);
  const seconds = (v: number) => `${v.toFixed(2)} s`;
  if (!song.audio.length) {
    return (
      <p className="panel-hint custom-sound">
        The sampler plays one of the song's own sounds on the keys. Record something on a sound track, or Import a sound file, then right-click its clip and choose <b>Play this sound on the keys</b>.
      </p>
    );
  }
  return (
    <div className="custom-sound sampler">
      <label className="field">
        <span>Sound</span>
        <select
          value={sample?.audioId ?? ""}
          aria-label="The sound the sampler plays"
          onChange={(e) => {
            const chosen = song.audio.find((a) => a.id === e.target.value);
            if (!chosen) return;
            s().updateTrack(track.id, { sample: wholeSample(chosen, sample?.slices ?? 0) });
            play(sample?.slices ? SLICE_BASE : 60);
          }}
        >
          {!sample && <option value="">Choose a sound…</option>}
          {song.audio.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} ({a.seconds.toFixed(1)} s)
            </option>
          ))}
        </select>
      </label>
      {sample && info && (
        <>
          {picture && (
            <svg className="sampler-wave" viewBox="0 0 159 2" preserveAspectRatio="none" aria-hidden="true">
              <path d={picture} />
              {sample.slices > 0 && Array.from({ length: sample.slices - 1 }, (_, i) => <line key={i} x1={((i + 1) * 159) / sample.slices} x2={((i + 1) * 159) / sample.slices} y1={0} y2={2} />)}
            </svg>
          )}
          <div className="segmented two" role="radiogroup" aria-label="How the sound is played">
            {([0, 8] as const).map((n) => {
              const chopped = n > 0;
              const selected = chopped === sample.slices > 0;
              return (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={selected ? "selected" : ""}
                  title={chopped ? "Cut the sound into equal slices, one a key from C3 up — tap out new rhythms from a loop or a phrase" : "Play the whole sound on any key: higher keys play it faster and higher, lower ones slower and lower"}
                  onClick={() => {
                    if (selected) return;
                    s().updateTrack(track.id, { sample: { slices: n, whole: chopped } });
                    play(chopped ? SLICE_BASE : 60);
                  }}
                >
                  {chopped ? "Chopped" : "On the keys"}
                </button>
              );
            })}
          </div>
          {sample.slices > 0 ? (
            <label className="field">
              <span>Slices</span>
              <select value={sample.slices} aria-label="How many slices" onChange={(e) => s().updateTrack(track.id, { sample: { slices: Number(e.target.value) } })}>
                {SLICE_CHOICES.map((n) => (
                  <option key={n} value={n}>
                    {n} slices, on {pitchName(SLICE_BASE)} to {pitchName(SLICE_BASE + n - 1)}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label className="field">
              <span>Plays as it is on</span>
              <select value={sample.root} aria-label="The key that plays the sound as it is" title="The key that plays the sound just as it was recorded: if you sang an A, choose an A so the keys play in tune" onChange={(e) => s().updateTrack(track.id, { sample: { root: Number(e.target.value) } })}>
                {Array.from({ length: 49 }, (_, i) => 36 + i).map((p) => (
                  <option key={p} value={p}>
                    {pitchName(p)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <SliderRow label="Starts at" words={seconds(sample.start)} value={sample.start} min={0} max={info.seconds} step={0.01} usual={0} title="Where in the sound it starts: cut off a gap or a breath at the beginning (double-click for the very start)" make={(sg, v) => edits.updateTrack(sg, track.id, { sample: { start: Math.min(v, sample.end - 0.05) } })} />
          <SliderRow label="Ends at" words={seconds(sample.end)} value={sample.end} min={0} max={info.seconds} step={0.01} usual={info.seconds} title="Where in the sound it ends (double-click for the very end)" make={(sg, v) => edits.updateTrack(sg, track.id, { sample: { end: Math.max(v, sample.start + 0.05) } })} />
          <label className="check-row" title="On: every note plays the whole sound (or slice), however short. Off: the sound stops when the note does">
            <input
              type="checkbox"
              checked={sample.whole}
              onChange={(e) => {
                s().updateTrack(track.id, { sample: { whole: e.target.checked } });
                e.currentTarget.blur();
              }}
            />
            <span>
              Play all of it <span className="muted">— even when a note is let go</span>
            </span>
          </label>
        </>
      )}
    </div>
  );
}

/** "Your own sound": a simple synth shaped with a few friendly settings, starting from a ready-made one if wanted. */
function CustomSoundSettings({ track }: { track: Track }) {
  const s = useStore.getState;
  const sound = soundOf(track);
  const play = () => window.setTimeout(() => hear(track.id, 60, 100, 0.8), 30);
  const pct = (v: number) => percent(v);
  const row = (label: string, key: Exclude<keyof CustomSound, "wave">, title: string, words?: (v: number) => string) => (
    <SliderRow label={label} words={(words ?? pct)(sound[key])} value={sound[key]} usual={DEFAULT_SOUND[key]} title={`${title} (double-click for the usual)`} make={(sg, v) => edits.updateTrack(sg, track.id, { sound: { [key]: v } })} />
  );
  return (
    <div className="custom-sound">
      <p className="panel-hint">Make the sound your own: start from one of these, then change it with the settings below. A click on a key in the Keys panel plays it.</p>
      <div className="preset-row" role="group" aria-label="Starting points">
        {SOUND_PRESETS.map((p) => (
          <button
            key={p.name}
            type="button"
            className={`text-button small-button${sameSound(sound, p.sound) ? " active" : ""}`}
            onClick={() => {
              s().updateTrack(track.id, { sound: p.sound });
              play();
            }}
          >
            {p.name}
          </button>
        ))}
      </div>
      <div className="segmented four" role="radiogroup" aria-label="The wave the sound is made from">
        {SOUND_WAVES.map((w) => (
          <button
            key={w.wave}
            type="button"
            role="radio"
            aria-checked={sound.wave === w.wave}
            className={sound.wave === w.wave ? "selected" : ""}
            title={w.hint}
            onClick={() => {
              s().updateTrack(track.id, { sound: { wave: w.wave } });
              play();
            }}
          >
            {w.name}
          </button>
        ))}
      </div>
      {row("Brightness", "brightness", "How much of the top of the sound comes through: low is dark and soft, high is bright and buzzy")}
      {row("Fade in", "fadeIn", "How slowly each note swells in: none for a sharp start, lots for a slow, dreamy one", (v) => (v > 0.02 ? pct(v) : "at once"))}
      {row("Hold", "hold", "How much of its loudness a note keeps while it's held: low dies away like a plucked string, high holds like an organ")}
      {row("Ring on", "ringOn", "How long a note rings on after it ends")}
      {row("Thickness", "thickness", "Copies of the sound a little out of tune with each other: thicker and wider", (v) => (v > 0.02 ? pct(v) : "off"))}
      {row("Bass layer", "bassLayer", "A pure note an octave below, for weight", (v) => (v > 0.02 ? pct(v) : "off"))}
      {row("Vibrato", "vibrato", "A gentle wobble in pitch that comes in as the note is held, like a singer's", (v) => (v > 0.02 ? pct(v) : "off"))}
    </div>
  );
}

/** Finishing touches on the whole song: bass, treble and a gentle squeeze before the master volume. */
function FinishSettings({ song }: { song: Song }) {
  const f = finishOf(song.finish);
  return (
    <>
      <div className="field-label">
        Finishing touches <span className="muted">— on the whole song</span>
      </div>
      <SliderRow label="Song bass" words={toneWords(f.lows)} value={f.lows} min={-1} max={1} step={0.05} usual={0} title="More or less low end in the whole song (double-click for no change)" make={(sg, v) => edits.setFinish(sg, { lows: Math.abs(v) < 0.03 ? 0 : v })} />
      <SliderRow label="Song treble" words={toneWords(f.highs)} value={f.highs} min={-1} max={1} step={0.05} usual={0} title="More or less sparkle at the top of the whole song (double-click for no change)" make={(sg, v) => edits.setFinish(sg, { highs: Math.abs(v) < 0.03 ? 0 : v })} />
      <SliderRow label="Song squeeze" words={f.squeeze > 0 ? percent(f.squeeze) : "off"} value={f.squeeze} usual={0} title="Squeezes the whole song together so it sounds fuller and steadier, as finished songs do (double-click for off)" make={(sg, v) => edits.setFinish(sg, { squeeze: v })} />
    </>
  );
}

function SongSettings({ song }: { song: Song }) {
  const s = useStore.getState;
  return (
    <>
      <h3>Song</h3>
      <div className="field-row">
        <NumberBox label="Tempo" value={song.bpm} unit="bpm" min={MIN_BPM} max={MAX_BPM} step={1} title="How fast the song goes, in beats per minute" onCommit={(v) => s().setBpm(v)} />
        <label className="field">
          <span>Beats in a bar</span>
          <select value={song.beatsPerBar} aria-label="Beats in a bar" onChange={(e) => s().setBeatsPerBar(Number(e.target.value))}>
            {[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => (
              <option key={n} value={n}>
                {n}/4
              </option>
            ))}
          </select>
        </label>
      </div>
      <SliderRow label="Master volume" words={percent(song.master)} value={song.master} usual={0.8} title="The volume of the whole song (double-click for the usual 80%)" make={(sg, v) => ({ ...sg, master: v })} />
      <KeyPicker song={song} label />
      {song.tracks.length > 0 && <FinishSettings song={song} />}
      {song.tracks.length === 0 ? (
        <p className="panel-hint">
          Pick a card to begin. The <b>Library</b> has ready-made drum beats, bass lines and chords.
        </p>
      ) : (
        <>
          <p className="panel-hint">Click a track to see its settings here — its instrument, volume, reverb and echo. Click a clip to see the clip's.</p>
          <h3>Tip</h3>
          <p className="panel-hint">
            Press <kbd>Space</kbd> to play and stop. Click the numbered ruler to choose where playing starts, and drag across the yellow strip above it to repeat a part while you work on it.
          </p>
          <p className="panel-hint">
            The <b>Library</b> has ready-made drum beats, bass lines and chords to build on.
          </p>
        </>
      )}
    </>
  );
}
