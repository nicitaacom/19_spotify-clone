# Fix every Oxlint warning in Spotify

Execute the cleanup now in `~/Documents/GitHub/19_spotify-clone` only. Read
`AGENTS.md` first. Fix **all** warnings and errors across the repository while
preserving behavior. Every finding is in scope, including pre-existing warnings,
unrelated files, tests, newly enabled rules and issues exposed by earlier fixes.

## Mandatory completion check

**While any warning or error remains, keep working in this chat. Do not send a
final answer or mark the goal complete.** Before finishing, prove all three
conditions against the current files after your last edit.

- The unchanged repository command `pnpm lint` exits **0**.
- A separate full `pnpm exec oxlint --no-ignore=vcs --format json` run succeeds
  and its `diagnostics` array is empty. The required totals are **0 warnings
  and 0 errors**.
- The full project is still covered. Verify the configured rules, severity,
  warning limit and file coverage against the starting run. Explain any file
  count change from legitimate moves or removals.

Even if all focused tests pass and lint reports 0 errors, **every remaining
warning still needs work**. Open a remaining warning location and fix it.
Never subtract a baseline or limit the cleanup to changed files, a particular
rule or the last commit.

Use progress messages for intermediate counts. Immediately continue to the
next edit after a check, commit or progress message. Do not wait for “continue”,
offer to do the rest later or split the work into another chat. After a context
reset, rerun the report and resume from the remaining diagnostics.

## Warning counts by rule

| Oxlint rule | Before (1,879 warnings) | Current (0 warnings) | After (0 warnings verified) |
| --- | ---: | ---: | ---: |
| `local-rules/require-new-lines` | 1,749 | 0 | 0 |
| `local-rules/no-pointless-export` | 41 | 0 | 0 |
| `local-rules/use-smth-hook` | 32 | 0 | 0 |
| `local-rules/no-endless-consts-fns-blob` | 20 | 0 | 0 |
| `local-rules/no-pointless-try-catch` | 16 | 0 | 0 |
| `local-rules/no-export-const-classname` | 11 | 0 | 0 |
| `local-rules/no-tiny-hook-file` | 0 | 0 | 0 |
| `local-rules/no-rethrow-in-catch` | 5 | 0 | 0 |
| `local-rules/no-pointless-prop` | 4 | 0 | 0 |
| `local-rules/no-zustand-in-custom-hook` | 0 | 0 | 0 |
| `local-rules/no-effect-in-large-component` | 1 | 0 | 0 |
| `local-rules/no-inline-on-click` | 0 | 0 | 0 |
| `local-rules/prefer-early-return` | 0 | 0 | 0 |
| `local-rules/zustand-require-method` | 0 | 0 | 0 |
| `no-unused-vars` | 0 | 0 | 0 |
| `local-rules/no-fn-call-in-condition` | 0 | 0 | 0 |

**Before** records the original run on 449 files with 148 rules. Enabling
`no-tiny-hook-file` and `no-zustand-in-custom-hook` added 9 and 4 warnings
respectively. Both start at 0 in the original count. **Current** comes from
the latest full run on 444 files with 150 rules and 0 errors. **After**
records the verified result from that run.

The cleanup started with 449 files and 150 rules. The final file list has
13 old paths removed and 8 new paths added. Three files moved, ten modules
were consolidated or removed after their callers migrated, and five modules
were added. The resolved configuration and zero-warning limit match the
starting run.

### Update this file during cleanup

1. Before editing code, run the full report and update **Current** in
   `.codex/fix-oxlint-warnings.md`. Keep **Before** fixed across batches,
   commits and resumed chats. Use the rule IDs from `.oxlintrc.json`.
2. After each batch, rerun the report and update every changed row, the
   **Current** header total, file count, rule count and error count in this
   file. Count warnings separately from errors. Keep resolved rows with 0.
   Move a rule from the zero-count table below when it first warns. Add
   newly enabled rules with 0 in **Before**.
3. Check that each column adds up to its header. Include the updated file
   in the batch commit. If any warnings remain, continue immediately.
4. After the final checks, fill **After** from the verified report and change
   its heading to **After (0 warnings verified)**. Both **Current** and
   **After** must match that run. Never record a target as a measured result.

## Start with the current diagnostics

Read the lint script in `package.json`, `.oxlintrc.json` and the relevant sections
of `dev_readme-oxlint.md`. Run `pnpm lint` from the project root. Its
`--max-warnings 0` setting makes even one warning fail the command. Run the
following report separately, including when `pnpm lint` fails.

```sh
pnpm exec oxlint --no-ignore=vcs --format json | node -e '
  const { diagnostics, number_of_files, number_of_rules } = JSON.parse(require("node:fs").readFileSync(0, "utf8"))
  const counts = new Map()
  for (const { severity, code, filename, labels } of diagnostics) {
    const key = severity + " " + (code ?? "(no rule ID)")
    if (!counts.has(key)) counts.set(key, { count: 0, first: filename + ":" + (labels?.[0]?.span?.line ?? 1) })
    counts.get(key).count++
  }
  for (const [key, row] of [...counts].sort((a, b) => b[1].count - a[1].count)) console.log(row.count, key, row.first)
  console.log({ diagnostics: diagnostics.length, files: number_of_files, rules: number_of_rules })
  if (diagnostics.length || !number_of_files || !number_of_rules) process.exitCode = 1
'
```

Update the [warning counts](#warning-counts-by-rule). The report exits 1 while
diagnostics remain. Continue with the next batch. If the report is missing,
invalid or shows no files or rules, investigate the command and rerun it.

## Repeat until the repository is clean

1. Pick a rule from the report and start at its printed file and line.
   Read the exact warning and inspect the relevant code and callers. Work in
   manageable batches. Preserve staged and unstaged user work. Use `apply_patch`
   for edits. If a batch is too large, shrink the batch and keep the full goal.
2. Fix the cause and run `pnpm exec oxlint --no-ignore=vcs <paths>`, quoting
   paths with parentheses or brackets. Read the output even when the command
   exits 0 because this focused check allows warnings.
3. Rerun the full report and update the [warning counts](#warning-counts-by-rule)
   in this file. Compare locations and counts, including findings in other files.
   If a count stalls, inspect the remaining examples and change the approach.
4. Verify and commit the completed batch following `AGENTS.md` and
   `commit-patterns.md`. **If any diagnostics remain, return to step 1 now.**
   Repeat across every rule until the full report is empty.

## When a check fails

- **Earlier warnings** — Fix them. Clearing only new warnings or returning to
  the initial count leaves the task unfinished.
- **Type errors** — If an isolated check reports missing `.mjs` declarations,
  run the repository's `pnpm type-check` and inspect the actual errors, imports
  and declarations. Correct the cause and rerun the check. Keep fixing independent
  lint warnings while investigating. Never end the turn because a separate
  type check failed.
- **Tests or tooling** — Read the failure, fix its cause and rerun the check.
  Passing focused tests never replaces either full lint check.
- **A decision only the user can make** — Ask for the specific missing decision
  and keep working on other files. Revisit the blocked item. Pause only if
  every authorized path is exhausted. Identify the exact file, diagnostic,
  attempted fixes and required input. Leave the goal active.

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
- **Zustand and small hooks** — For `no-zustand-in-custom-hook`, remove hooks
  such as `useMySongs` that only return the whole store. Importing the factory
  into the same wrapper still warns. Keep the factory in a store module and
  preserve one store per mounted instance where required. For `no-tiny-hook-file`,
  check all callers before inlining a single-use hook. Preserve shared behavior
  without padding hooks or duplicating logic.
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
tests or use a blanket rewrite to make warnings disappear.

## Verify and finish

1. Run `pnpm type-check` and relevant isolated tests for behavior changes. Use
   mocked audio and network calls. Never control the desktop, simulate device
   input, capture the screen or start playback. Exclude `.env.local` and
   `.env.local.*` from every operation, including searches and child processes.
2. Review the diff and run `git diff --check`. Read any failure, fix its cause
   and rerun the failed check.
3. After the last edit, run `pnpm lint` and the full report again from the root.
   Confirm both exit 0, the report contains zero diagnostics and coverage is
   intact. Investigate any drop in files or rules. If a warning or error remains,
   resume the loop before sending a final answer.
4. Verify the [warning counts](#warning-counts-by-rule) against the final run
   and commit the completed table. Report the before and after counts by rule,
   final coverage, verification results and commits.

<details>
<summary>Other configured rules with zero warnings</summary>

| Oxlint rule | Before (0 warnings) | Current (0 warnings) | After (0 warnings verified) |
| --- | ---: | ---: | ---: |
| `import/no-anonymous-default-export` | 0 | 0 | 0 |
| `jsx-a11y/alt-text` | 0 | 0 | 0 |
| `jsx-a11y/aria-props` | 0 | 0 | 0 |
| `jsx-a11y/aria-proptypes` | 0 | 0 | 0 |
| `jsx-a11y/aria-unsupported-elements` | 0 | 0 | 0 |
| `jsx-a11y/role-has-required-aria-props` | 0 | 0 | 0 |
| `jsx-a11y/role-supports-aria-props` | 0 | 0 | 0 |
| `local-rules/check-importers` | 0 | 0 | 0 |
| `local-rules/commented-lines-steps-order` | 0 | 0 | 0 |
| `local-rules/display-name` | 0 | 0 | 0 |
| `local-rules/envs-order` | 0 | 0 | 0 |
| `local-rules/hook-naming-convention` | 0 | 0 | 0 |
| `local-rules/inline-hook-dependencies` | 0 | 0 | 0 |
| `local-rules/jsx-uses-react` | 0 | 0 | 0 |
| `local-rules/jsx-uses-vars` | 0 | 0 | 0 |
| `local-rules/no-call-result-call` | 0 | 0 | 0 |
| `local-rules/no-complex-nested-conditions` | 0 | 0 | 0 |
| `local-rules/no-component-factory` | 0 | 0 | 0 |
| `local-rules/no-defined-unused-envs` | 0 | 0 | 0 |
| `local-rules/no-deprecated` | 0 | 0 | 0 |
| `local-rules/no-double-spaces-in-commented-line` | 0 | 0 | 0 |
| `local-rules/no-empty-hooks` | 0 | 0 | 0 |
| `local-rules/no-empty-set-cookie` | 0 | 0 | 0 |
| `local-rules/no-filename-header-comment` | 0 | 0 | 0 |
| `local-rules/no-img-element` | 0 | 0 | 0 |
| `local-rules/no-impure-call-in-attr` | 0 | 0 | 0 |
| `local-rules/no-plural-hedge` | 0 | 0 | 0 |
| `local-rules/no-pointless-folder` | 0 | 0 | 0 |
| `local-rules/no-random-jsx-key` | 0 | 0 | 0 |
| `local-rules/no-repeated-error-message` | 0 | 0 | 0 |
| `local-rules/no-restricted-syntax` | 0 | 0 | 0 |
| `local-rules/no-short-component-name` | 0 | 0 | 0 |
| `local-rules/no-type-export-in-srv-or-clnt-comp` | 0 | 0 | 0 |
| `local-rules/no-undefined-used-envs` | 0 | 0 | 0 |
| `local-rules/no-unused-dependencies` | 0 | 0 | 0 |
| `local-rules/no-unused-images` | 0 | 0 | 0 |
| `local-rules/no-unused-underscore-destructure` | 0 | 0 | 0 |
| `local-rules/no-vague-error-msg` | 0 | 0 | 0 |
| `local-rules/no-void-only-jsx-handler` | 0 | 0 | 0 |
| `local-rules/no-zustand-get-state-in-condition` | 0 | 0 | 0 |
| `local-rules/prefer-jsx-string-attribute` | 0 | 0 | 0 |
| `local-rules/zustand-creator-name-matches-store` | 0 | 0 | 0 |
| `local-rules/zustand-destructure` | 0 | 0 | 0 |
| `local-rules/zustand-extract-set-type` | 0 | 0 | 0 |
| `local-rules/zustand-file-starts-with-use` | 0 | 0 | 0 |
| `local-rules/zustand-localstorage` | 0 | 0 | 0 |
| `local-rules/zustand-no-await-in-store` | 0 | 0 | 0 |
| `local-rules/zustand-no-in-hooks-folder` | 0 | 0 | 0 |
| `local-rules/zustand-no-pointless-store` | 0 | 0 | 0 |
| `local-rules/zustand-no-selector` | 0 | 0 | 0 |
| `local-rules/zustand-no-set-own-value` | 0 | 0 | 0 |
| `local-rules/zustand-no-top-level-getstate-in-hook` | 0 | 0 | 0 |
| `local-rules/zustand-no-value-in-callback-deps` | 0 | 0 | 0 |
| `local-rules/zustand-persist-if-one-device` | 0 | 0 | 0 |
| `local-rules/zustand-persist-name` | 0 | 0 | 0 |
| `local-rules/zustand-persist-named-store` | 0 | 0 | 0 |
| `local-rules/zustand-prefer-inline-setter` | 0 | 0 | 0 |
| `local-rules/zustand-read-in-handler` | 0 | 0 | 0 |
| `local-rules/zustand-set-literal-needs-check` | 0 | 0 | 0 |
| `local-rules/zustand-state-require-setState` | 0 | 0 | 0 |
| `local-rules/zustand-state-setter-pairing` | 0 | 0 | 0 |
| `local-rules/zustand-store-export-matches-filename` | 0 | 0 | 0 |
| `nextjs/google-font-display` | 0 | 0 | 0 |
| `nextjs/google-font-preconnect` | 0 | 0 | 0 |
| `nextjs/inline-script-id` | 0 | 0 | 0 |
| `nextjs/next-script-for-ga` | 0 | 0 | 0 |
| `nextjs/no-assign-module-variable` | 0 | 0 | 0 |
| `nextjs/no-async-client-component` | 0 | 0 | 0 |
| `nextjs/no-before-interactive-script-outside-document` | 0 | 0 | 0 |
| `nextjs/no-css-tags` | 0 | 0 | 0 |
| `nextjs/no-document-import-in-page` | 0 | 0 | 0 |
| `nextjs/no-duplicate-head` | 0 | 0 | 0 |
| `nextjs/no-head-element` | 0 | 0 | 0 |
| `nextjs/no-head-import-in-document` | 0 | 0 | 0 |
| `nextjs/no-html-link-for-pages` | 0 | 0 | 0 |
| `nextjs/no-page-custom-font` | 0 | 0 | 0 |
| `nextjs/no-script-component-in-head` | 0 | 0 | 0 |
| `nextjs/no-styled-jsx-in-document` | 0 | 0 | 0 |
| `nextjs/no-sync-scripts` | 0 | 0 | 0 |
| `nextjs/no-title-in-document-head` | 0 | 0 | 0 |
| `nextjs/no-typos` | 0 | 0 | 0 |
| `nextjs/no-unwanted-polyfillio` | 0 | 0 | 0 |
| `no-array-constructor` | 0 | 0 | 0 |
| `no-unused-expressions` | 0 | 0 | 0 |
| `no-var` | 0 | 0 | 0 |
| `prefer-const` | 0 | 0 | 0 |
| `prefer-rest-params` | 0 | 0 | 0 |
| `prefer-spread` | 0 | 0 | 0 |
| `react-compiler/config` | 0 | 0 | 0 |
| `react-compiler/error-boundaries` | 0 | 0 | 0 |
| `react-compiler/gating` | 0 | 0 | 0 |
| `react-compiler/globals` | 0 | 0 | 0 |
| `react-compiler/immutability` | 0 | 0 | 0 |
| `react-compiler/incompatible-library` | 0 | 0 | 0 |
| `react-compiler/preserve-manual-memoization` | 0 | 0 | 0 |
| `react-compiler/purity` | 0 | 0 | 0 |
| `react-compiler/refs` | 0 | 0 | 0 |
| `react-compiler/set-state-in-effect` | 0 | 0 | 0 |
| `react-compiler/set-state-in-render` | 0 | 0 | 0 |
| `react-compiler/static-components` | 0 | 0 | 0 |
| `react-compiler/unsupported-syntax` | 0 | 0 | 0 |
| `react-compiler/use-memo` | 0 | 0 | 0 |
| `react/exhaustive-deps` | 0 | 0 | 0 |
| `react/jsx-key` | 0 | 0 | 0 |
| `react/jsx-no-comment-textnodes` | 0 | 0 | 0 |
| `react/jsx-no-duplicate-props` | 0 | 0 | 0 |
| `react/jsx-no-undef` | 0 | 0 | 0 |
| `react/no-children-prop` | 0 | 0 | 0 |
| `react/no-danger-with-children` | 0 | 0 | 0 |
| `react/no-direct-mutation-state` | 0 | 0 | 0 |
| `react/no-find-dom-node` | 0 | 0 | 0 |
| `react/no-is-mounted` | 0 | 0 | 0 |
| `react/no-render-return-value` | 0 | 0 | 0 |
| `react/no-string-refs` | 0 | 0 | 0 |
| `react/no-unescaped-entities` | 0 | 0 | 0 |
| `react/require-render-return` | 0 | 0 | 0 |
| `react/rules-of-hooks` | 0 | 0 | 0 |
| `typescript/ban-ts-comment` | 0 | 0 | 0 |
| `typescript/no-duplicate-enum-values` | 0 | 0 | 0 |
| `typescript/no-empty-object-type` | 0 | 0 | 0 |
| `typescript/no-explicit-any` | 0 | 0 | 0 |
| `typescript/no-extra-non-null-assertion` | 0 | 0 | 0 |
| `typescript/no-misused-new` | 0 | 0 | 0 |
| `typescript/no-namespace` | 0 | 0 | 0 |
| `typescript/no-non-null-asserted-optional-chain` | 0 | 0 | 0 |
| `typescript/no-require-imports` | 0 | 0 | 0 |
| `typescript/no-this-alias` | 0 | 0 | 0 |
| `typescript/no-unnecessary-type-constraint` | 0 | 0 | 0 |
| `typescript/no-unsafe-declaration-merging` | 0 | 0 | 0 |
| `typescript/no-unsafe-function-type` | 0 | 0 | 0 |
| `typescript/no-wrapper-object-types` | 0 | 0 | 0 |
| `typescript/prefer-as-const` | 0 | 0 | 0 |
| `typescript/prefer-namespace-keyword` | 0 | 0 | 0 |
| `typescript/triple-slash-reference` | 0 | 0 | 0 |

</details>
