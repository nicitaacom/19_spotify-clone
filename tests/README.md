# Tests

Put Vitest suites in `tests/vitest/` under the feature they cover. Keep helpers beside their suite; use `tests/utils/` for helpers shared by multiple features. Node tests, browser tests, SQL and fixtures stay in their existing locations.

- One suite: `pnpm exec vitest run tests/vitest/search/searchShortcut.test.tsx`
- One feature: `pnpm exec vitest run tests/vitest/search/`
- All Vitest suites: `pnpm test:vitest`
- Playlist tags: `pnpm test:playlist-tags`

Vitest uses jsdom and the isolated `tests/fixtures` environment directory. Mock external services and audio in tests.
