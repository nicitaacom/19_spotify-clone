# Fix every lint warning in Spotify

Work only in `~/Documents/GitHub/19_spotify-clone`. Read `AGENTS.md` first.
Implement the fixes in this chat and keep going until the existing `pnpm lint`
command exits 0 with **zero warnings and zero errors** across the repository.
This project uses Oxlint. Keep the existing toolchain and application behavior.

## Get a fresh count

1. Check for staged and unstaged work in the affected files. Preserve it and
   keep it out of your commits. Use `apply_patch` for edits.
2. Read the lint script in `package.json`, `.oxlintrc.json` and the relevant
   sections of `dev_readme-oxlint.md`. Run `pnpm lint` from the repository root.
3. Run `pnpm exec oxlint --no-ignore=vcs --format json`. Group the diagnostics
   by severity, rule and file. Keep the line numbers and messages for each batch.
   The “Count warnings” section in `dev_readme-oxlint.md` has a per-rule command.

The handoff run found **1,967 warnings, 0 errors and 248 affected files**.
Oxlint checked 445 files with 146 rules. Use the fresh results, including any
new rules or files. The counts below are a starting point.

| Rule in the Oxlint report | Warnings |
| --- | ---: |
| `local-rules(require-new-lines)` | 1,817 |
| `local-rules(no-pointless-export)` | 52 |
| `local-rules(use-smth-hook)` | 32 |
| `local-rules(no-endless-consts-fns-blob)` | 20 |
| `local-rules(no-pointless-try-catch)` | 16 |
| `local-rules(no-export-const-classname)` | 11 |
| `react-hooks(exhaustive-deps)` | 6 |
| `local-rules(no-rethrow-in-catch)` | 5 |
| `local-rules(no-pointless-prop)` | 4 |
| `local-rules(no-unused-images)` | 2 |
| `local-rules(no-fn-call-in-condition)` | 1 |
| `local-rules(no-effect-in-large-component)` | 1 |

## Fix the causes

- **Layout** — Keep whitespace edits separate from logic changes. Follow
  `oxlint-rules/obvious/require-new-lines.js` for blank lines, statements,
  blocks and object lists. Preserve comments, strings and JSX text. Recheck
  affected files after each batch because a new line can expose another finding.
- **Hooks and components** — Group related handlers and state by responsibility.
  Reuse existing hooks where possible. In `components/EditSongModal.tsx`, preserve
  layout effect timing and cleanup. Check dependencies for stale values, repeated
  requests and render loops. Keep modal instances independent. Move derived values
  to the hook that needs them and preserve conditional styles.
- **Exports** — Follow imports, aliases, re-exports, dynamic uses, tests and Next.js
  entry points. Keep helpers private to their actual owner where possible. Check
  all callers before moving or removing an export.
- **Error handling** — Preserve the original error, cleanup and retry behavior.
  Distinguish an intentional fallback from a swallowed failure. Check both success
  and failure paths before removing a catch.
- **Tests and assets** — Include test files in the cleanup. Preserve the reset
  behavior in `tests/vitest/backup/backupTransferUi.test.tsx`. For image warnings
  reported on `next.config.js`, check the paths in the messages, dynamic uses and
  validation records. Preserve user evidence. Never add dummy references or delete
  files solely because a rule flagged them.

Keep all configured rules, severity levels, file coverage and the warning limit
intact. Do not edit the plugins, add suppressions, create fake callers, weaken
tests or use a blanket rewrite to make warnings disappear. If a finding needs a
user decision, record the exact path and reason and finish all independent fixes.

## Verify and finish

1. Check each batch with `pnpm exec oxlint --no-ignore=vcs <paths>`, quoting
   paths with parentheses or brackets. Rerun the full check for cross-file rules.
2. Run `pnpm type-check` and relevant isolated tests for behavior changes. Use
   mocked audio and network calls. Never control the desktop, simulate device
   input, capture the screen or start playback. Exclude `.env.local` and
   `.env.local.*` from every operation, including searches and child processes.
3. Rerun `pnpm lint` and the full JSON command. Check the exit status, warning
   and error totals and the files covered. Investigate any drop in coverage.
   Read failures, fix their causes and rerun until clean.
4. Review the diff, run `git diff --check` and follow the repository commit
   instructions. Report before and after counts by rule, verification results,
   commits and any unresolved items with their locations.
