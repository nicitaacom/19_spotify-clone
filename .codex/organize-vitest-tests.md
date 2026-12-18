# Organize and run Spotify’s Vitest tests

Work only in `~/Documents/GitHub/19_spotify-clone`. Read `AGENTS.md` first.
Move the Vitest suites into `tests/vitest/` by feature, add regression tests for
uncovered behavior, and run them. Finish the implementation and verification
in this chat. Leave application behavior and unrelated work unchanged.

## 1. Establish the baseline

- Inspect `vitest.config.mts`, the test scripts in `package.json`, and the imports
  and test names in `tests/`. Check for uncommitted edits before moving files.
  Preserve them and keep other people's changes out of your commits.
- Run `pnpm exec vitest list --filesOnly`, `pnpm exec vitest list --json` and
  `pnpm exec vitest run`. Record file paths, test names, totals, skips and failures.
  Check for Vitest files the current `tests/*.test.tsx` pattern misses.
- Leave Node's `node:test` suites, Oxlint rule tests, SQL, browser tests and
  `tests/fixtures/` in place. Keep their commands working.

## 2. Group suites by the behavior they check

Use this map for the 30 existing Vitest files. Each name below keeps its
`.test.tsx` suffix. Place any newer suites beside the feature they exercise.

| Folder under `tests/vitest/` | Existing suites |
| --- | --- |
| `account/` | `accountLayout`, `visitAnalytics` |
| `backup/` | `backupTransferUi`, `siteBackupRoute`, `songExportArchive` |
| `library/` | `libraryPermissions`, `libraryPermissionUi` |
| `player/` | `deletedSongState`, `editorHooks`, `mobileRepeat`, `playbackAccess`, `playerKeyboardSeek`, `playerPlaybackIntent` |
| `playlists/` | `deletePlaylistButton`, `editPlaylistHotkey`, `playlistArtworkAccess`, `playlistTagFlow`, `songPlaylistPermissions` |
| `requests/` | `songRequestForm`, `songRequestReview`, `songSuggestionsSignIn` |
| `search/` | `musicSearch`, `searchShortcut` |
| `songs/` | `deleteSongConfirmation`, `editSongHotkey`, `songDeleteRoute`, `songUploadAuth` |
| `tags/` | `songTagsInput`, `songTagTranslationFlow`, `songTagTranslationRequest` |

- In `vitest.config.mts`, set `test.include` to `['tests/vitest/**/*.test.{ts,tsx}']`.
  Keep jsdom, both aliases and the isolated `envDir` pointing to `tests/fixtures`.
- In `package.json`, add `"test:vitest": "vitest run"` and point `test:playlist-tags`
  at `tests/vitest/playlists/playlistTagFlow.test.tsx`. Update any other references
  to moved files, including imports, mocks, fixture paths and documentation.
- Keep helpers beside their suite. Share a helper in `tests/utils/` only when
  multiple features need it. Reset stores, timers, mocks and DOM state between tests.

## 3. Add meaningful local tests

Check existing assertions first. Pick a real gap and add focused Vitest cases.
For example, resolve two searches in reverse order and verify the newest results
remain visible, or reject a playlist save and verify the draft survives a retry
without a duplicate write. If those cases already exist, choose another gap.

Use controlled promises for pending, success, failure and retry. Assert the visible
result or resulting state and relevant request counts. Mock audio, clocks, network,
storage and external services as needed. Keep tests independent of execution order.

Use only files, terminal commands and isolated tests. No Cypress, browser automation,
UI/UX report, screenshots, recordings, simulated device input or real playback.
Make zero hosted requests. Never access `.env.local` or `.env.local.*`, including
through searches or child processes. Never start Next.js for this task.

## 4. Prove the move preserved coverage

1. Repeat both Vitest list commands. Match every original test name to its new
   file exactly once. Check for duplicate discovery, missing cases and new skips.
2. Run the changed suites individually, then `pnpm test:playlist-tags`,
   `pnpm test:vitest` and `pnpm type-check`. Read each failure, fix its cause
   within scope and rerun. Keep unrelated failures separate. Never weaken an
   assertion, skip a test or filter out a failing suite to get a green run.
3. Add a short `tests/README.md` explaining where tests belong and how to run
   one suite, a feature and all Vitest tests. Follow the repository commit rules.
4. Report before and after counts, the new behaviors tested, commands and results,
   and any remaining blockers with their file paths.
