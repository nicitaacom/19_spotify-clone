# Player — Architecture & Known Bug Fixes

## Stack

- **`useSound`** (Howler.js wrapper) — audio playback
- **`usePlayer`** (Zustand store) — global player state: activeId, isPlaying, playbackCommand, savedPosition, etc.
- **`usePlayerProgress`** (Zustand store) — `progress` only, apart from `usePlayer` so its 400ms change re-renders nothing but the bar
- **`Player.tsx`** — renders the fixed bottom bar, handles keyboard shortcuts, mounts `<PlayerContent key={song.id-songUrl} />`
- **`PlayerProgressBar.tsx`** — the progress bar, a click or a drag seeks (1 `requestSeek` on release), the one component that reads `usePlayerProgress`
- **`PlayerContent.tsx`** — owns the `useSound` instance, all Howler callbacks, play/pause/seek logic
- **`usePreloadNextTrack.ts`** — polls `sound.seek()` on an interval to drive the progress bar, preloads the next track at 80% through

---

## Key design decisions

### `key` prop on `<PlayerContent>`

```tsx
<PlayerContent key={`${song.id}-${songUrl}`} song={song} songUrl={songUrl} />
```

Forces a full React remount (and Howler `sound.unload()`) when the song changes. This is intentional — it's the cleanest way to reset all Howler state without managing complex teardown logic manually.

### `html5: true` on `useSound`

```ts
const [play, { pause, sound }] = useSound(songUrl, { html5: true, ... })
```

Required for large MP3s (>~10MB). Without it the browser tries to decode the entire file into Web Audio API memory and fails with "Decoding audio data failed". With `html5: true` the browser streams via a `<audio>` element instead.

**Side effect:** Howler fires `onpause` multiple times in rapid succession when using `html5: true`. See bug fix below.

### Track start and `savedPosition`

`startPlayback` updates the queue, active song, loading state, saved position, and `play` command in one Zustand update. `PlayerContent` waits for its Howl to load, then consumes that command. Cleanup saves the current position when the same song is being reloaded; the next `play` command restores it after the audio starts.

---

## Bug fixes

### Bug: Song restarts from 0 on Space / pause-resume (infinite ONPAUSE loop)

**Symptom:** Pressing Space to pause caused the song to restart from the beginning on the next play. Progress bar showed stale position.

**Root cause:** With `html5: true`, Howler can emit several pause events close together. Treating every event as a new state change could re-run the same pause command.

**Fix:** The `onpause` handler exits when the player is already paused. The command effect also records each `playbackCommandId` once. It keeps `sound` as a dependency so a newly loaded Howl can receive a pending play command.

```ts
// In useSound onpause callback — guard against duplicate fires
onpause: () => {
  if (!isPlayingRef.current) return  // ← breaks the loop
  recordPaused()
},
```

**Rule going forward:** Any Howler callback (`onpause`, `onplay`, `onend`) must guard against being called when already in the target state. Use `isPlayingRef.current` (a ref, not state) as the guard — refs don't trigger re-renders.

### Bug: Paused music resumes after a refresh

The player stores the latest play or pause intent independently of the current audio instance. Player controls and media-session controls send commands through the same store. Native pauses and completed playback record pause intent too, so a refreshed URL or remount can preserve it. A late playback callback checks that intent before continuing, and stall recovery only runs while playback is requested.

Playlist song links select a track in the paused state. The song ID stays in the address for sharing. The shared player store records which commands were handled, so a page or player refresh cannot replay a previous Play command.

If the audio fails to load while paused, the player remembers that failure without starting music. The next Play request obtains a fresh audio URL and resumes through the normal recovery path instead of trying to play the failed Howl.

On `pagehide`, the site pauses its player and cancels pending song access requests. A page restored from the browser's back or forward cache waits for a new Play action.

---

### Bug: Play after the song ended pauses again

**Symptom:** The last song of the queue ended. Each click on Play started it at 185.05 of 185.10 s and it paused 0.1 s later.

**Root cause:** `handleEndRef` pauses the Howl, and a paused Howl keeps its position: the last 0.45 s of the song. The next `.play()` went on from there and ended at once.

**Fix:** `playSound` checks the position with `trackFinished`. In the last 0.45 s it runs `seekCurrentSound(0)` first, so the song starts from 0. A song paused in the middle keeps its position. The cleanup effect leaves `savedPosition` as it is for an ended song, so a refreshed audio URL starts from 0 too.

---

### Bug: Duplicate playback and next track failing to start

**Symptoms:** A new track appeared in the player but did not start, or playback started twice.

**Causes:** `useSound` captures Howler callbacks when it constructs a Howl, and HTML5 Howler can create another audio node if `.play()` is called while a node is already playing. Track selection also used several separate store updates, so the active song and play intent could be observed at different times.

**Fix:**

- `usePlayer.startPlayback` atomically sets the queue, active song, loading state, and a new `play` command. Initial selection, next, and previous use this action. Next plays the following queue song and stops after the last one. Previous wraps to the last song. The advance control is `next` (following song) or `one` (same song).
- `PlayerContent` waits for its sound instance, then handles each command ID once. It no longer has a separate mount-autoplay path.
- Every start goes through `playSound`, which skips calls while Howler is already playing or a request is pending. Natural end reads current repeat and queue state through a ref.
- Cleanup saves the position when the same track is reloaded and leaves it paused. Pressing Play restores that position. If the player requested a replacement URL to recover from a playback failure, it can send a new Play command while the listener's play intent is still active.

**Rule going forward:** keep track selection and play intent together in `startPlayback`, and never call HTML5 Howler `.play()` without the `playing()` and pending-request guards.

---

### Bug: Progress bar frozen / showing stale time after tab switch

**Symptom:** After switching tabs, the progress bar stayed frozen at the position from before the tab switch.

**Root cause:** The progress polling interval in `usePreloadNextTrack` only runs when `isPlaying === true`. On tab switch, `isPlaying` local state resets to `false` (component re-renders), so the interval stopped and never restarted.

**Fix:** The polling effect also watches `isPlayingInStore` (from Zustand) as a fallback — the store value stays `true` across re-renders triggered by tab switch, so the interval restarts correctly.

---

### Bug: headphone pause leaves the pause icon

**Symptom:** Pausing from headphones or Chrome's toolbar media controls left the pause icon showing. The next click on Play did nothing, and a second click was needed to resume.

**Root cause:** No `mediaSession` `play` or `pause` handler was registered. The browser paused Howler's `<audio>` element directly. Howler's `onpause` did not run, so `isPlaying` stayed `true` and `sound.playing()` stayed `true`. `playSound` then returned early.

**Fix:**

- `play` and `pause` media actions call `requestPlaybackCommand`, the same path as the Play button.
- `mediaSession.playbackState` is set to `"playing"` in `onplay` and `"paused"` in `onpause`.
- A native `pause` listener covers pauses that send no media action, such as a Bluetooth disconnect or Android audio focus. If the element is paused while Howler still reports playing, and stall recovery is not running, the listener calls Howler's `pause` so `onpause` updates the icon.

**Rule going forward:** Headphone and browser media buttons go through `requestPlaybackCommand`. A pause of the `<audio>` element also pauses the Howl, except while stall recovery is pausing on purpose.

---

### Bug: Space, F10 and the Play button could silently do nothing

**Symptom:** Pressing Space or F10, or clicking the round Play/Pause button, sometimes did not start or stop the song. No error appeared - the button just stayed in its old state.

**Root cause:** The command effect in `PlayerContent.tsx` claims each `playbackCommandId` once, then (for a pause) defers the actual pause to a `queueMicrotask` and cancels it if the effect's cleanup runs first. That cleanup also fires on an ordinary re-render whenever any of the effect's other dependencies (`pausePlayback`, `playSound`, `refreshAudioForRecovery`, `seekCurrentSound`, `setSavedPosition`) got a new identity for unrelated reasons - a `handledPlaybackCommandId` the effect had already claimed, so nothing retried the command.

**Fix:** Those five callbacks are read through refs updated on every render, so the effect's dependency array is only `[activeId, playbackCommand, playbackCommandId, song.id, sound]` - the exact set of things that mean a command actually changed. A same-instance re-render with the same `playbackCommandId` no longer re-runs the effect, so its cleanup has no further chance to cancel the queued pause. The effect still legitimately cancels when a newer command, a different song, or a swapped `sound` (a remount) supersedes it.

**Rule going forward:** an effect that defers work via `queueMicrotask`/`setTimeout` and cancels it on cleanup must only list dependencies that should legitimately restart that work. Route every other value the callback needs through a ref kept current on each render, otherwise an unrelated dependency change silently drops the deferred action.

Checked: `tests/vitest/player/playerCommandRace.test.tsx` reproduces the drop (an unstable callback identity on each render) and asserts Space pause/play still land. `pnpm test:vitest`, `pnpm type-check`, and oxlint on `components/PlayerContent.tsx` pass.

### Replaced audio

`invalidateSongPlayUrl(songId)` clears cached signed URLs after an upload replaces a song. Mounted `useSongPlayUrl` instances request the new address, which remounts the active Howl through its existing URL key. This prevents the player and preloader from reusing an address for the removed audio file.

## Progress bar

The progress bar is driven by a `setInterval` in `usePreloadNextTrack` polling the active sound ID through `seekCurrentSound() / sound.duration()` every 400ms. It is **not** event-driven. Only this interval updates ongoing progress; a second interval used to overwrite the position after a seek. This means:

- Progress resets to 0 on song change (`currentSong.id` dep in the reset effect)
- If the interval stops (e.g. `isPlaying` goes false), progress freezes at the last polled value — this is intentional while paused
- `setProgress(0)` is also called in `PlayerContent` when `sound` becomes null during re-init
- every writer calls `usePlayerProgress.getState().setProgress(...)` - a writer that called `usePlayerProgress()`
  would subscribe and render every 400ms again. `progress` used to sit in `usePlayer`: every song row, `Sidebar`,
  `Header` and `PlayerContent` (all read `usePlayer()` whole) rendered 2.5 times a second while a song played

### One song address for the preload and the player

`/api/songs/[id]/play` signs a new storage address on each request. `usePreloadNextTrack` asked for the next song at
80%, downloaded it, and `Player.tsx` asked again when that song started - a different address, so the browser cache
missed and the song downloaded a second time, after one more `/play` round trip. `useSongPlayUrl` keeps one address
per user + song while it has 10+ minutes left, so the player starts from the preloaded bytes. A retry
(`attempt > 0`, an expiring address or a failed one) always asks `/play` again. The console shows
`[player] song url for <id> in <ms>ms`, `[player] song url reused <id>` and `[player] preloading next song <id>`.

### Seeking on self-hosted storage

The self-hosted Supabase signed download returned HTTP `200` with the whole MP3 even when asked
for `Range: bytes=100000-101023`. A streaming HTML5 audio element needs a `206` byte-range
response to seek to an unbuffered point; without it, clicking the progress bar could restart the
song.

`/api/songs/[id]/play` now returns a same-origin stream URL. That URL checks song access on each
request and responds to single byte ranges with `206`, `Content-Range`, and `Accept-Ranges`. It asks
storage for the range first. If storage ignores it, the route discards preceding bytes as a stream
and sends only the requested bytes to the player. This avoids buffering the full song in the
server's memory, though a deep seek still makes storage transmit all bytes up to that point.

### Network stalls

Howler does not expose the native HTML media `waiting` or `stalled` events. `PlayerContent`
therefore attaches listeners to the HTML5 audio node owned by the Howl:

- `waiting`, `stalled`, and media `error` switch the control to a buffering spinner
- `playing` clears buffering as soon as media is flowing again
- a five-second watchdog retries from the current position while that position is still inside the song
- the ended event, a freeze in the last 0.45 seconds, and a jump from later than 2 seconds back to the first second all advance to the following queue song
- an `online` event retries immediately after connectivity returns
- after three failed retries playback is paused and the user gets an error instead of an
  indefinitely stuck pause button/progress bar

The buffering spinner remains clickable so the user can cancel recovery and pause.

### Bug: the same song starts again while Next song will play is showing

Symptom: the advance control showed Next song will play, and the finished song started from 0.

The player reads a signed storage address. That file can jump back to the start when the bytes finish. `libs/playerTrackEnd.ts` treats that jump, a freeze in the last 0.45 seconds, and the ended event as the end. `handleEnd` then plays the following queue song. The same song plays from the start only when the control shows This song repeats.

A seek from the progress bar, the replay control, or the 0 key is ignored by that check. A stall in the middle of the song still retries in place. A stall in the last 0.45 seconds advances.

## Exclusive playback across tabs

The Account page has an opt-in **Stop music playing in other tabs** switch. Its value is stored by
Zustand persist under `exclusive-playback-preference`, keyed by Supabase user ID. localStorage has
no expiry; a `storage` listener rehydrates the store when another open tab changes the preference.

When enabled, `PlaybackSyncProvider` connects to Pusher Channels cluster `eu` and subscribes to the
authenticated user's `private-playback-{userId}` channel. Starting playback publishes a
`playback-started` event through the authenticated `/api/pusher/playback` server route. Other tabs
pause all registered playback engines. A same-browser `BroadcastChannel` sends the same event
immediately so a newly opened tab cannot miss a Pusher event while its WebSocket is still
subscribing.

- the fixed site player
- Slow & Reverb
- 8D Generator

The Pusher subscription authorization route only signs the private channel matching the current
Supabase user. `PUSHER_APP_ID` and `PUSHER_SECRET` remain server-only;
`NEXT_PUBLIC_PUSHER_APP_KEY` is the only credential included in the browser bundle.

Required environment variables:

```dotenv
PUSHER_APP_ID=''
NEXT_PUBLIC_PUSHER_APP_KEY=''
PUSHER_SECRET=''
```

## Keyboard shortcuts

| Key | Action |
|-----|--------|
| `Space` or `F10` | Toggle play/pause |
| `Escape` | Seek to 0 (restart) |
| `0` | Seek to 0:00 |
| `F8` | Stop (pause + seek to 0) |
| `ArrowRight` | Seek forward 5 seconds |
| `ArrowLeft` | Seek back 5 seconds |
| `Shift` + `ArrowRight` | Next song |
| `Shift` + `ArrowLeft` | Previous song |

On `Slow & Reverb`, `8D Generator` and `Compress File` with a file open, `Space` and `F10` play or pause that file (`hooks/useSpacebarPlayback.ts`). While a song is playing in the player bar, they pause that song.

Tap either arrow to seek 5 seconds. Holding an arrow previews the destination in 5-second steps while audio keeps playing. Repeated key presses move the preview at most once every 150 ms. Releasing the arrow seeks once to the previewed position. Howler pauses and restarts the HTML5 stream on each seek, so applying every key repeat directly can break playback into short fragments.

Shift+Arrow follows the on-screen playlist order. Reordering or removing a row in the playlist that is playing updates that order, so the next press plays the next row.

Shortcuts are ignored when focus is on an `INPUT`, `TEXTAREA`, or `contentEditable` element.
Song rows (`MediaItem`, `SongItem`) are not focusable on purpose, so Space pauses the current song instead of starting the clicked row.

On mobile, the repeat button beside Play toggles the same `repeatMode` as the desktop advance control. Its pressed state indicates that the current song will repeat.

## Play and pause from another tab

| Key | Who can use it |
|-----|--------|
| `⏯` (many laptops have it on an F key) | everyone, nothing to install: `usePlayerMediaSession` in `components/PlayerContent.tsx` |
| `F10` | only a browser that has the extension in `extension/` |

A web page gets `F10` only while its own tab is in front, in every browser. `⏯` goes to the browser through the computer itself, so it also works from another tab.

Checked on Linux on 26.12.2026, song playing and another tab in front:

| Browser | `⏯` | `F10` with the extension |
|-----|--------|--------|
| Chrome | pauses and plays | not checked |
| Brave, Chromium, Opera, Firefox | pauses and plays | pauses and plays |
| Edge, Safari, Windows, Mac | not checked | not checked |

## F10 from another tab

Add the extension once, in the browser that plays the music:

```text
Chrome, Edge, Brave, Opera, Chromium:
chrome://extensions  ->  Developer mode: on  ->  Load unpacked  ->  pick the extension/ folder

Firefox, until Firefox is closed:
about:debugging  ->  This Firefox  ->  Load Temporary Add-on  ->  pick extension/manifest.json

then press F5 on the music.jokik.fi tab and on the tabs that were already open
```

For other people it has to be in the store of each browser. Safari also needs a Mac with Xcode to build it.

- `extension/manifest.json` names `background.js` twice: Chrome reads `service_worker`, Firefox and Safari read `scripts`.
- `f10-play-pause@music.jokik.fi` in `extension/manifest.json` is the extension's ID for Firefox, it is no email address.
- `extension/key.js` runs in every tab. On `F10` it sends `play-pause`.
- `extension/background.js` finds the music.jokik.fi tab that makes sound, else the one used last, and passes it on.
- In that tab `extension/key.js` fires a `Space` keydown, so the site's own shortcut plays or pauses.
- `F10` then belongs to the music on every website, also on one that uses `F10` for something else.
- It works between the tabs of 1 browser. `F10` pressed in VS Code or on the New Tab page does not reach it.
