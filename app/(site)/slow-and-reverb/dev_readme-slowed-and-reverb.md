# dev_readme — Slow & Reverb

> A standalone `/slow-and-reverb` tool that turns any local audio file into a
> "slowed + reverb" edit **entirely in the browser** — no upload, no server, no
> DB. Everything below reflects the code in this folder as it actually is.

---

## 0. Why this exists (in plain words)

People make `slowed + reverb` edits of songs constantly.
**Problem:** The usual options is awebsite that:

1. upload your file to some server
2. has bad UI/UX
3. ask you for money

So drop in an MP3, drag the sliders (Speed / Reverb / Pitch / Bass),
hit a preset, watch a live waveform, and download a 320 kbps MP3 of the result.

Key constraint that shaped everything: **it must never touch the global player or
any backend.** The file stays on the user's machine. All processing is the Web
Audio API. That's why there is no Redis / Supabase / zustand in this feature —
see §1.3.

---

## 1. How does it look like?

![Slow & Reverb UI](../../../public/slowed-and-reverb.png)

### 1.1 UI components

| What you see in the image                                        | Component (file)                                                                                                                             |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| The whole page shell + Header + footer                           | [page.tsx](./page.tsx)                                                                                                                       |
| Everything inside (state owner, 2-column layout)                 | [components/SlowReverbEditor.tsx](./components/SlowReverbEditor.tsx)                                                                         |
| Green audio-reactive **background** (from the track's cover art) | [components/AlbumArt.tsx](./components/AlbumArt.tsx)                                                                                         |
| **Left panel** — Speed / Reverb / Pitch / Bass rows              | [components/EffectSliderRow.tsx](./components/EffectSliderRow.tsx), [components/PitchToggleRow.tsx](./components/PitchToggleRow.tsx)         |
| The range input inside each row                                  | [components/Slider.tsx](../../../components/Slider.tsx) (shared, extended)                                                                   |
| `PRO` chip next to Pitch / Bass                                  | [components/ProBadge.tsx](./components/ProBadge.tsx)                                                                                         |
| Download button + "Output length"                                | [components/DownloadButton.tsx](./components/DownloadButton.tsx)                                                                             |
| **Right panel** — filename pill, waveform, presets               | [components/SlowReverbEditor.tsx](./components/SlowReverbEditor.tsx)                                                                         |
| The canvas waveform + play button + time row                     | [components/Waveform.tsx](./components/Waveform.tsx)                                                                                         |
| Empty state (before upload): dropzone + 4-step guide             | [components/FileDropZone.tsx](./components/FileDropZone.tsx)                                                                                 |
| Full-screen drop layer (before upload and with a track open)     | [components/FullScreenDropOverlay.tsx](./components/FullScreenDropOverlay.tsx)                                                               |

### UI logic / engine files (no visible DOM of their own)

| Concern                                                    | File                                                           |
| ---------------------------------------------------------- | -------------------------------------------------------------- |
| The audio engine (state, playback, seek, params, download) | [hooks/useSlowReverbEngine.ts](./hooks/useSlowReverbEngine.ts) |
| Full-window drag detection                                 | [hooks/useDocumentDrag.ts](./hooks/useDocumentDrag.ts)         |
| Plays the file through one `<audio>` element, seeks it     | [lib/filePlayer.ts](./lib/filePlayer.ts)                       |
| Where every MP3 frame starts (for an exact seek)           | [lib/mp3Frames.ts](./lib/mp3Frames.ts)                         |
| The outline of an MP3 for the wave, unpacked in pieces     | [lib/mp3Peaks.ts](./lib/mp3Peaks.ts)                           |
| The Web Audio graph builder (live **and** offline)         | [lib/buildEffectsGraph.ts](./lib/buildEffectsGraph.ts)         |
| Granular pitch shifter (transpose independent of speed)    | [lib/pitchShifter.ts](./lib/pitchShifter.ts)                   |
| Generated reverb impulse response (2.5 s noise decay)      | [lib/impulseResponse.ts](./lib/impulseResponse.ts)             |
| Offline render for export (`OfflineAudioContext`)          | [lib/renderOffline.ts](./lib/renderOffline.ts)                 |
| MP3 encode via `@breezystack/lamejs`, 320 kbps, chunked    | [lib/encodeMp3.ts](./lib/encodeMp3.ts)                         |
| Extract embedded cover art from MP3 ID3 `APIC`             | [lib/id3AlbumArt.ts](./lib/id3AlbumArt.ts)                     |
| `formatTime(sec)` → `m:ss`                                 | [lib/format.ts](./lib/format.ts)                               |

### 1.2 Types + file pathname

The single source of truth for state is the hook's return interface —
[hooks/useSlowReverbEngine.ts](./hooks/useSlowReverbEngine.ts):

```ts
// hooks/useSlowReverbEngine.ts
export interface PresetValues {
  speed: number // 0.5 .. 1.5
  reverb: number // 0 .. 100 (%)
  bass: number // 0 .. 100 (%)
  pitchSt: number // -12 .. +12 semitones (0 = pitch disabled)
}

export interface SlowReverbEngine {
  loadFile(file: File): Promise<void>
  fileName: string | null
  wave: AudioBuffer | Float32Array | null // what the wave is drawn from, null while it is being read
  duration: number // ORIGINAL track seconds
  isPlaying: boolean
  getPosition(): number // live playhead seconds (not React state)
  togglePlay(): void
  seek(seconds: number): void
  speed: number
  setSpeed(v: number): void
  reverb: number
  setReverb(v: number): void
  bass: number
  setBass(v: number): void
  pitchSemitones: number
  setPitchSemitones(v: number): void
  pitchEnabled: boolean
  setPitchEnabled(v: boolean): void
  applyPreset(values: PresetValues): void
  isRendering: boolean
  download(): Promise<void>
  clear(): void
  albumArtUrl: string | null // object URL of embedded cover, or null
  getKickLevel(): number // 0..1 kick/808 onset strength (bg reactivity); see lib/kickDetector.ts
}
```

The graph builder — [lib/buildEffectsGraph.ts](./lib/buildEffectsGraph.ts):

```ts
// lib/buildEffectsGraph.ts
export interface EffectsParams {
  speed: number
  reverb: number // 0-100
  bass: number // 0-100
  pitchSemitones: number // -12..+12, on TOP of speed's natural pitch shift
  pitchEnabled: boolean
}
export function semitonesToRatio(semitones: number): number // 2 ** (st / 12)
```

The pitch shifter — [lib/pitchShifter.ts](./lib/pitchShifter.ts):

```ts
// lib/pitchShifter.ts
export interface PitchShifter {
  input: GainNode
  output: GainNode
  setRatio(ratio: number, time: number): void // 0.5 .. 2.0 (clamped)
}
```

### 1.3 Where the data lives — ASCII data-flow tree

**There is no external store.** No Redis, no Supabase, no zustand. This is a
deliberate design decision (see §4). State is 100% page-local React state/refs,
and the audio itself lives in the browser's Web Audio graph in memory.

```
User's local file (File object — never leaves the browser)
   │
   │  loadFile(file)
   ▼
useSlowReverbEngine.ts  ── all state lives here ──────────────────────────────┐
   │                                                                          │
   ├─ React useState  (drives re-renders → the UI you see)                    │
   │     fileName, wave, duration, isPlaying, speed, reverb, bass,            │
   │     pitchSemitones, pitchEnabled, isRendering, albumArtUrl               │
   │                                                                          │
   ├─ React useRef    (hot values read at 60fps WITHOUT re-rendering)         │
   │     ctxRef (AudioContext), playerRef (FilePlayer: one <audio>),          │
   │     lowshelfRef, wetGainRef, pitchShifterRef, kickAnalyserRef,           │
   │     openGenerationRef, fileRef (for Download), *Ref mirrors              │
   │                                                                          │
   └─ Web Audio graph  (the actual sound, built once per opened file)        │
         buildEffectsGraph() connects:                                        │
            MediaElementAudioSourceNode → pitchShifter → lowshelf(bass)       │
                → dry ─────────────┐                                          │
                → convolver(reverb) → wet ─┴→ destination (speakers)          │
            source → lowpass×2(120Hz) → kickAnalyser (tap, getKickLevel)      │
                                                                              │
   returns SlowReverbEngine ───────────────────────────────────────────────┘
   │
   ▼
SlowReverbEditor.tsx  (destructures the engine, lays out the two panels)
   │
   ├─ AlbumArt        ← albumArtUrl, pitchEnabled, pitchSemitones, isPlaying, getKickLevel
   ├─ Waveform        ← wave, duration, isPlaying, getPosition, onSeek, onTogglePlay
   ├─ EffectSliderRow ← speed/reverb/bass  + set*
   ├─ PitchToggleRow  ← pitchSemitones, pitchEnabled + set*
   └─ DownloadButton  ← download, isRendering

Download path (separate, transient — no persisted state):
   download() → unpack(file) → renderOffline(OfflineAudioContext, same graph)
             → encodeMp3(320 kbps, chunked) → Blob → <a download> → revoke
```

Cross-page: [page.tsx](./page.tsx) sets a CSS variable `--srv-bg` on
`document.documentElement` (via a `useEffect` in `SlowReverbEditor`) so the whole
page shell dims/brightens with pitch. That variable is the only thing that
escapes the component subtree, and it's removed on unmount.

### 1.4 Screenshots of "how data looks in each store"

**Not applicable.** There is no Redis / Supabase / EasyBase store to screenshot —
all data is in-memory React state and Web Audio nodes (see §1.3). The equivalent
"inspect the data" views are:

- **React state:** React DevTools → the `SlowReverbEditor` hook (`useSlowReverbEngine`).
- **The audio graph:** Chrome DevTools → the **Web Audio** panel (`chrome://media-internals`
  / the Web Audio tab) shows the live node graph and the `AudioContext`.
- **The playing file:** the `<audio>` element in `playerRef.current.element` (it is not on the page);
  its `currentTime` counts from where its current source begins.
- **The wave:** the `wave` state: a `Float32Array` of low/high pairs for an MP3, the unpacked
  `AudioBuffer` for other formats.

If this feature ever needed persistence, this is the section that would grow a
Supabase/Redis screenshot. Today it intentionally has none.

---

## 2. Terminology

| Term                      | Meaning here                                                                                                                                                                                              |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Speed**                 | `HTMLMediaElement.playbackRate` with `preservesPitch = false`, so tempo **and** natural pitch change together (the classic "slowed" sound). Range 0.5–1.5.                                                |
| **Pitch** (semitones)     | An **independent** transposition on top of speed, done by the granular shifter. `-12..+12` st; `2^(st/12)` = ratio. FL-Studio mental model: "play C5 content as C4" = `-12`. `0` = disabled (dry bypass). |
| **Reverb**                | Wet/dry mix (0–100%) into a `ConvolverNode` fed by a generated 2.5 s decaying-noise impulse response.                                                                                                     |
| **Bass boost**            | `BiquadFilterNode` `lowshelf` at 200 Hz; `gain = bass/100 * 12` dB.                                                                                                                                       |
| **Preset**                | A `PresetValues` bundle applied to all four controls at once. Six of them (see §3).                                                                                                                       |
| **Position / playhead**   | Seconds into the **original** track: where the element's current source begins + `element.currentTime`.                                                                                                   |
| **Frame list**            | The byte where each MP3 frame (a slice of 24-36 ms) starts, read from the 4-byte frame headers. `lib/mp3Frames.ts`.                                                                                       |
| **Unpacking**             | `decodeAudioData`: the whole file turned into samples in memory. Only Download waits for it (and the wave of a file that is not an MP3).                                                                  |
| **Wave outline**          | A low and a high value per 1152 samples of an MP3, enough to draw the wave. `lib/mp3Peaks.ts`.                                                                                                            |
| **Open generation**       | `openGenerationRef` counter. Work that an older file still has running is thrown away when a newer one is dropped.                                                                                        |
| **Kick reactivity**       | A passive tap `source → lowpass×2(120 Hz) → kickAnalyser` (pre-effects, so hats/claps/vocals are filtered out before measurement). `getKickLevel()` takes the tap's time-domain RMS and `lib/kickDetector.ts` flags an onset when it spikes above the track's own recent average (energy-relative → song-independent). The background scales/blurs on those onsets = kicks/808s. |
| **IR (impulse response)** | The reverb "room". Synthesized noise with exponential decay — no asset file.                                                                                                                              |
| **Offline render**        | `OfflineAudioContext` re-runs the _same_ graph faster-than-realtime to produce the downloadable buffer.                                                                                                   |

---

## 3. How it works — ASCII walkthroughs

### 3.1 The signal graph (the same effects live and in the export)

```
                                             ┌────────────► dryGain ─────────┐
<audio> (live)     ─► pitchShifter ─► lowshelf ─┤                              ├─► destination
AudioBufferSource      (ratio)        (bass dB) └─► convolver ─► wetGain ──────┘
  (export)             │                              (IR)       (reverb%)
  speed = playbackRate └─ the source also goes ─► lowpass×2 (120 Hz) ─► kickAnalyser (getKickLevel)
```

- `buildEffectsGraph(ctx, source, params)` builds this for **both** the live
  `AudioContext` and the export `OfflineAudioContext`, so what you hear == what
  you download. Only the source differs.
- The live graph is built once per opened file. A slider moves an `AudioParam` with
  `setTargetAtTime(v, now, 0.03)`; speed sets `element.playbackRate`.

### 3.2 Opening a file: playable first, the wave after

```
loadFile(file)
   read the ID3 tag (cover art, title) and the MP3 frame headers   // ~0.1 s for 60 minutes
   openFilePlayer(file, frames)     // <audio> from an object URL, preservesPitch = false
   buildEffectsGraph(ctx, ctx.createMediaElementSource(element), params)
   setFileName(file.name)           // the editor shows, Play and the sliders work
   readWave(file)                   // ~9 s for 60 minutes, while the song can already play
      ├─ MP3:    readMp3Peaks(file)  // 64 KB at a time, keeps the outline only
      └─ others: unpack(file)        // decodeAudioData of the whole file
      setWave(read)                  // the flat line becomes the wave
```

A drop while an older file is still opening or being read wins (`openGenerationRef`).

### 3.3 Play, pause, seek and position

```
PLAY     ctx.resume(), element.play()          // onplay sets isPlaying
PAUSE    element.pause() -> onpause: ctx.suspend(), so the reverb tail stops too
END      onended: seek(0); the context stays on, so the reverb tail rings out
SEEK(t)  MP3:    element.src = file from the frame at t ; startSec = that frame's time
         others: element.currentTime = t
position = startSec + element.currentTime      // never more than the duration
```

- An MP3 is never sought with `element.currentTime`: the element guesses the byte from the
  bit rate. On a changing bit rate file that was measured up to 3.7 s off, and up to 140 s off
  without the `Xing` length header. The frame list (`lib/mp3Frames.ts`) lands exactly.
- A piece of an MP3 guesses its own length wrong too, so `duration` comes from the frame list.
- `isPlaying` follows the element's own `play` / `pause` events, so a keyboard media key keeps
  the button right.

`getPosition()` returns a number on demand (read by the waveform's rAF loop), so the parent
never re-renders at 60 fps.

### 3.4 The six presets (`SlowReverbEditor.tsx`)

```
── Row 1 (classic) ──────────────────────────────────────────
SLOWED&REVERB        speed 0.80  reverb 40%  pitch  0 st  bass  5%
SUPER SLOWED&REVERB  speed 0.70  reverb 40%  pitch  0 st  bass 10%
ULTRA SLOWED&REVERB  speed 0.60  reverb 40%  pitch  0 st  bass 20%
──────────────── separator ──────────────────────────────────
── Row 2 (custom, pitched down) ─────────────────────────────
PRESET 1             speed 0.85  reverb 60%  pitch -4 st  bass 20%
PRESET 2             speed 0.80  reverb 50%  pitch -6 st  bass 30%
PRESET 3             speed 0.75  reverb 40%  pitch -7 st  bass 35%
```

`applyPreset(values)` sets all four; `pitchSt !== 0` enables pitch, `=== 0`
disables it. A preset button highlights only when **all four values + the toggle
state** match current state.

### 3.5 Kick-reactive background (vizzy.io-style)

```
detection (engine, lib/kickDetector.ts): RMS of the 120Hz-lowpassed tap, compared
   to the track's own recent ~0.7s average → onset strength when it spikes (song-independent).

every animation frame (while playing):
   hit  = getKickLevel()                   // 0..1 onset strength (0 on non-kick frames)
   if hit > env:  env = hit                 // instant attack — snap to the hit
   env *= exp(-dt / DECAY_TAU_MS)           // time-based decay (frame-rate independent)
   background.scale  = REST_SCALE + env * KICK_RANGE   // 0.94 → 1.0, never above 1.0
   background.blur   = env * MAX_BLUR
on pause: 300 ms CSS transition eases scale/blur back to rest
```

Reacting to **flux** (the rise), not absolute level, is what makes it punch on
kicks instead of just swelling with loud/sustained bass. Ken-burns drift plays
on the `<img>` (CSS, 15 s) only while playing + pitched down, composing under the
JS pulse on the wrapper. See [components/AlbumArt.tsx](./components/AlbumArt.tsx).

### 3.6 Download

```
download():
   params = current live values
   song = unpack(file)                        // only now, ~6 s for 60 minutes
   rendered = renderOffline(song, params)     // OfflineAudioContext, faster-than-RT
   blob     = encodeMp3(rendered, 320 kbps)   // chunked with setTimeout(0) yields
   <a download="Track (slowed …).mp3"> click → URL.revokeObjectURL
```

Output length shown in the UI = `duration / speed` (the reverb tail adds ~2.5 s
in the rendered file when reverb > 0).

---

## 4. TODO & decisions made AGAINST

### Open TODO

- [ ] **Verify pause→resume + seek by hand.** Repro: load MP3 → play → pause at
      ~40% → play (must continue from ~40%, not 0) → click elsewhere on the
      waveform (playhead must jump there, playing or paused) → let it play to the
      natural end (must reset to 0). All four are wired; confirm in-browser.
- [ ] **Tune bass reactivity per-genre.** Repro: play a kick-heavy track vs. an
      ambient one; adjust `FLUX_GAIN` / `FLUX_GATE` / `DECAY` in
      [AlbumArt.tsx](./components/AlbumArt.tsx) if it over/under-reacts.
- [ ] **Album art fallback.** Tracks with no embedded `APIC` frame → no
      background (just the pitch-dim color). Consider a default gradient.
- [ ] **Large-file guard.** `decodeAudioData` puts the whole file into memory.
      Very long/hi-res files could spike RAM; no size cap today. A 60-minute MP3 takes about 1.4 GB
      unpacked. Only Download does that for an MP3; playback and the wave do not (see "Opening a file").
- [ ] **Reduced-motion.** `@media (prefers-reduced-motion)` already kills the CSS
      ken-burns; confirm the JS bass pulse should also be gated (currently it
      isn't).

### Decisions made AGAINST (and why)

| We did NOT…                                    | Why                                                                                                                                                                                        |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| …use Redis / Supabase / any backend            | The file never needs to leave the browser; adding a store would add upload latency, storage cost, and privacy risk for zero benefit. Everything is Web Audio in memory.                    |
| …put state in a zustand store                  | State is page-local and dies with the page. A global store would risk colliding with the app's real player (`usePlayer`) and the bottom `<Player />`. Plain `useState`/`useRef` is enough. |
| …touch the global `usePlayer` / bottom player  | This tool must not hijack or conflict with normal playback. It owns its own isolated `AudioContext`.                                                                                       |
| …use `use-sound`/Howler (like the main player) | Howler's `html5` mode does not give its `<audio>` to a Web Audio effects graph. We connect our own element with `createMediaElementSource`.                                                |
| …use wavesurfer.js                             | A ~100-line canvas peak renderer integrates better than fighting wavesurfer's own playback model.                                                                                          |
| …unpack the file before playing                | A 60-minute MP3 took 5.7 s to unpack, and the `<audio>` element plays it after 23 ms (measured 26.12.2026).                                                                                |
| …use the element's own seek on an MP3          | It lands seconds or minutes off on a changing bit rate (see "Play, pause, seek and position").                                                                                             |
| …offer WAV download                            | Kept the UI to one button: a single 320 kbps MP3. WAV added a dropdown and huge files for little gain.                                                                                     |
| …drive the playhead from React state at 60fps  | Would re-render the whole editor every frame. Instead `getPosition()` is read imperatively inside the waveform's rAF loop.                                                                 |
| …bundle a reverb IR audio file                 | The IR is synthesized (noise + exponential decay) at runtime — no asset to ship or fetch.                                                                                                  |
| …use `next/image` for the background           | The cover is a runtime `blob:` object URL the Next image optimizer can't process; a plain `<img>` with `object-cover` is simpler and correct.                                              |
| …react the background to bass **volume**       | Sustained bass would keep it permanently zoomed. We react to **onset (flux)** so it punches on kicks/808s instead.                                                                         |

```

```
