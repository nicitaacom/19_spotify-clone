# plan-27 — Slow & Reverb: a long song plays at once

## 0. Why this exists

A long song takes a long time to open on `/slow-and-reverb`: the page unpacks the whole file before it shows
anything. A 60-minute MP3 (37 MB) is about 1.4 GB unpacked and opened in 5.5 s on a quiet run, longer when the
laptop is short on memory. Your words: _"but it was tooooo slow"_.

This plan makes the song playable straight from the file. The wave drawing arrives later.

> **🔥 Priority:** P2 — my guess: it does not move outreach<br/>
> **📅 created_at:** 26.12.2026<br/>
> **🚦 Status:** 👀 In review — tasks 1-3 coded on 26.12.2026, Task 4 waits for your test<br/>
> **🤖 Recommended model:** Opus · high effort · think hard<br/>
> **🔛 Depends on:** nothing (the `Opening "<name>"…` message is in commit `bb88405`)<br/>
> **📄 Related docs:** [dev_readme-slowed-and-reverb](<../app/(site)/slow-and-reverb/dev_readme-slowed-and-reverb.md>)<br/>
> **🕒🤔 Estimated time:** not asked yet<br/>
> **🕒🧪 testing_ends_at:** not set yet<br/>
> **🕒✅ Factual time:** not done yet<br/>

📍 Current flow: drop a 60-minute MP3 on `/slow-and-reverb` -> wait while the whole file unpacks -> song appears<br/>
🎯 Expected flow: drop a 60-minute MP3 on `/slow-and-reverb` -> `Play` works at once -> the wave appears later

## 1. Confirmed by reading the code

- `useSlowReverbEngine.ts:235` — `await ctx.decodeAudioData(arrayBuffer)` unpacks the whole file before any
  `setFileName` / `setBuffer`.
- `useSlowReverbEngine.ts:151` — `buildEffectsGraph(ctx, buf, params)` plays an `AudioBuffer`.
- `Waveform.tsx:42` — `computePeaks` reads `audioBuffer.getChannelData(0)`.
- `useSlowReverbEngine.ts:427` — `renderOffline(buf, …)`: `Download` needs the unpacked samples.
- `useCompressFileEngine.ts:267` — `Compress File` already plays big files from `URL.createObjectURL(file)`.
- `compress-file/lib/transcodeMp3.ts` — already unpacks an MP3 in 256 KB pieces with `MPEGDecoder`.

## 2. Terminology

| Word | Meaning |
| --- | --- |
| unpack | `decodeAudioData`: the whole file turned into samples in memory |
| wave | the `Waveform` drawing with the `Play` button |
| peaks | the lowest and highest sample of each bar in the wave |

## 3. How it should work

```
today      drop -> read file -> unpack all (1.4 GB) -> song name, wave, Play

task 2     drop -> song name, Play ------------------------> plays at once
                     `-- unpack in the background ---------> wave, Download

task 3     drop -> song name, Play ------------------------> plays at once
                     `-- MP3 pieces, keep peaks only ------> wave
                                           click Download -> unpack -> render
```

Sound path, before and after (only the first box changes):

```
AudioBufferSourceNode  -> pitch shifter -> bass -> dry + reverb -> speakers
MediaElementSourceNode -> pitch shifter -> bass -> dry + reverb -> speakers
```

## 4. Decisions made (do not re-open)

- Playback goes through an `<audio>` element, the effects stay as they are.
- The wave is a flat line until its peaks are ready.
- `Download` keeps today's render, so a 60-minute download stays slow.
- `Slow & Reverb` first. `8D Generator` only after your test passes.

## 5. Code patterns to follow

- [AI_readme_code-sytle-patterns.md](../AI_readme_code-sytle-patterns.md)
- [dev_readme-ui.md](../dev_readme-ui.md) — Neon colours, no new styles
- mirror `useCompressFileEngine.ts`: `openGenerationRef` so a 2nd drop wins over a slow 1st one
- errors show the message, cause and name, as `useSlowReverbEngine.ts` does today

## 6. Tasks — 1 commit each

### ✅️ Task 1 — check the idea before any change

Measured on 26.12.2026 in a muted headless Chrome: your 60-minute MP3 and 10-minute rising test tones.

| Question | Result |
| --- | --- |
| Time to sound, your 60-minute MP3 | 23 ms with `<audio>`, 5.7 s to unpack the same file |
| Pitch at 0.6x / 0.8x / 1.25x | the same as today (600.6 / 799.8 / 1249.5 Hz from a 1000 Hz tone) |
| Seek, constant bit rate MP3 | exact |
| Seek, changing bit rate MP3 (yours) | sound up to 3.7 s away from the shown time |
| Same, without the `Xing` length header | up to 140 s away, length shown 419 s in place of 600 s |

Fix, measured too: list the byte where each MP3 frame starts (79 ms for 60 minutes), then on every click give
`<audio>` the file from that byte (`file.slice(offset)`). Off by 0.3 s at most, the measurement's own noise.
A piece guesses its own length wrong, so the length comes from the list. The idea holds, Task 2 includes the fix.

### 👀 Task 2 — `upd: slow reverb plays before unpacking`

- New `lib/mp3Frames.ts` (where each frame starts) and `lib/filePlayer.ts` (the `<audio>` element, seek by frame).
- `useSlowReverbEngine.ts` `loadFile`: `const audio = new Audio(URL.createObjectURL(file))` ->
  `audio.preservesPitch = false` -> `ctx.createMediaElementSource(audio)` -> on `loadedmetadata`:
  `setDuration(audio.duration)`, `setFileName(file.name)`.
- `buildEffectsGraph.ts`: take a source node (`AudioNode`) instead of an `AudioBuffer`. `renderOffline.ts`
  makes its own `createBufferSource()` and passes it in.
- `getPosition()` returns `audio.currentTime`, `seek(seconds)` sets `audio.currentTime = seconds`,
  `setSpeed(v)` sets `audio.playbackRate`.
- The unpack still happens, after the song is playable: `setBuffer(decoded)` draws the wave.
- `SlowReverbEditor.tsx`: the empty state depends on `fileName` alone.
- `DownloadButton.tsx`: disabled with `Preparing download…` until the unpack ends.

### 👀 Task 3 — `upd: draw the wave without unpacking`

- New `lib/mp3Peaks.ts`: read the MP3 in 64 KB pieces, keep a low and a high per 1152 samples.
- `Waveform.tsx` also takes that outline (`Float32Array`); `8D Generator` and `Compress File` pass it the
  unpacked song as before.
- `download()` unpacks on click: `unpack(file, ctx.sampleRate)` -> `renderOffline(…)`.
- m4a, wav and flac: the wave still comes from the whole unpacked file.

### ☐ Task 4 — `upd: 8d generator plays before unpacking`

- The same change in `use8dEngine.ts`, after you tested tasks 2 and 3.

## 7. Click-through after each task

- Drop the 60-minute MP3 -> `Play` works within a second or two.
- Move `Speed`, `Reverb`, `Bass`, `Pitch` while it plays -> each one is heard at once.
- Click in the wave -> it plays from there.
- Drop a 2nd song while the 1st still unpacks -> the 2nd one is shown.
- `Download` a short song -> the file sounds like the preview.
