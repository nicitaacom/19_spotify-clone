## Commit patterns

Write the subject as `type: message`. Use one line, lowercase wording, 12–45 characters,
no comma and no trailing period. Keep exact identifiers in the description.

Read [AGENTS.md](./AGENTS.md) before committing. Include a short description of the change
and how it was verified. Put a 🚨 TODO block first when a manual step remains.

### Types (from most to least used)

| type    | when                                                         |
| ------- | ------------------------------------------------------------ |
| `fix`   | correct a bug that affects app users                         |
| `upd`   | update existing behavior/code (not a new feature, not a fix) |
| `style` | UI/CSS only change, no logic change                          |
| `docs`  | documentation only, including this guide and `AGENTS.md`      |
| `feat`  | new feature                                                  |
| `chore` | renames, cleanup, types, logs, imports, non-behavior changes |

### Oxlint commits

Reserve `fix:` for a bug that affects app users. Use `chore:` for internal cleanup
that keeps the same behavior. Choose the subject by the purpose of the change,
even when the only files edited are components, hooks or stores.

| Change | Subject |
| --- | --- |
| Clear Zustand warnings | `chore(fix): oxlint zustand warns` |
| Correct an existing rule | `chore(fix): oxlint wrong warning line` |
| Add a new rule | `chore: oxlint add zustand filename rule` |

Every Oxlint fix starts with `chore(fix): oxlint`. The `(fix)` tag marks a
maintenance fix. For a new Oxlint rule, use plain `chore:` and name the rule.

### Type self-check (before you write the type)

Start with what a person can do differently after the change. Adding a helper for
playlist search can change how search works while the same search box stays in place.
A new file by itself says very little about the right commit type.

**Check presentation first.** A change limited to CSS or `className` takes `style:`
for a design choice or `style(fix):` for a visual bug. A row re-laid-out for a phone
or tablet is still a layout change. Describe the affected element and the symptom.

For example, changing a grid from four columns to two at narrow widths may fix
an overflowing row of playlist controls.

- Vague — `upd: playlist responsive pass`
- Specific — `style(fix): playlist controls overflow`

Ask these three questions before picking `feat:`, `upd:` or `fix:`. Repeat them
against the final diff before running `git commit`. An early subject can become
inaccurate as the work progresses.

1. **Can users do something new?** Use `feat:` for the first implementation of
   a capability. A new helper inside an existing flow still serves that flow.
   For example, a new sort function can change the order of existing song results.
2. **Did something users rely on break?** Use `fix:` for a crash, incorrect output
   or a stuck state. Describe the symptom that someone could reproduce.
   A wording change to a tooltip or label takes `upd:`, including the removal
   of a single sentence. See rule 4 for the removal shorthand.
3. **Did an existing feature change intentionally?** Use `upd:`. Name the new
   behavior, such as a different initial order in My Songs. See rule 20 for
   examples of changes that add code to an existing flow.

### When to use `(fix)` and `(perf)`

Use these tags to distinguish a correction or a measured speed improvement from
routine maintenance. The Oxlint prefix above is required for warning cleanup.

For a speed improvement, identify who waits. A shorter build takes `chore(perf):`.
A shorter wait for search results takes `fix(perf):`. Keep the operation and the
measurement conditions the same when comparing timings.

| Tag | Use |
| --- | --- |
| `chore(fix):` | Correct a problem in tooling, configuration or the build. |
| `chore(perf):` | Speed up a build, script or other internal task. |
| `fix(perf):` | Reduce a wait users experience, such as loading a playlist. |
| `style(fix):` | Correct a visual bug, such as a jumping control. |
| `chore:` or `style:` | Routine maintenance or a deliberate design change. |

Use `fix:` for a user-facing bug. There is no `fix(fix):` type.

For `style(fix):`, describe the actual defect. Content spilling past a container,
unexpected wrapping, a horizontal scrollbar and a jumping control are different
problems. The age of the defect does not change the type.

- `style(fix): player buttons overflow` describes a defect.
- `style: increase player button spacing` describes a design choice.

### Feature names

Keep the feature name in the message. Use `feat: playlist cover upload` for the
first implementation. Reserve parentheses for the tags in the table above.

### Examples

These subjects illustrate the format. Use a timing only after measuring it.

- `fix: search shows stale results`
- `fix: player skips the next song`
- `fix: playlist cover disappears on reload`
- `fix(perf): song search 820ms -> 210ms`
- `upd: sort my songs by upload date`
- `upd: show playlist counts in filters`
- `upd: shorten upload error text`
- `style: increase space between song rows`
- `style(fix): song title overlaps duration`
- `style(fix): playlist menu clips on mobile`
- `docs: explain player repeat modes`
- `docs: clarify oxlint commit subjects`
- `feat: playlist cover upload`
- `-chore: temporary player logs`
- `chore: err -> error`
- `chore: group vitest suites by feature`
- `chore: oxlint add zustand filename rule`
- `chore(fix): oxlint zustand warns`
- `chore(fix): oxlint wrong warning line`
- `chore(perf): speed up test discovery`

### Rules

1.  **Length limit.** Keep the full subject between 12 and 45 characters, including the prefix.
2.  **Simple words.** Describe the change in ordinary language. Put long names in the description.
3.  **Renames.** Use `old -> new`, for example `chore: err -> error`.
4.  **Removal shorthand.** A leading `-` before the type means removal.
    Use it when the whole commit deletes a complete item such as a script or route.

    A single sentence removed from a tooltip is a wording change. Use `upd:`.

    `-fix:` means removing a fix. Use plain `fix:` to correct a bug.

    - Removing temporary logs — `-chore: temporary player logs`
    - Shortening an existing label — `upd: shorten the upload label`

5.  **Keep the six types.** Ask before adding another type or tag.
6.  **Keep subjects unscoped.** Use parentheses only for the reason tags above.
7.  **Manual steps.** Start the body with 🚨 TODO only for an action the user needs
    to perform. See the manual steps section below. Keep `git push` out of the block.
8.  **New capabilities.** Use `feat:` when users gain an action they could not perform before.
9.  **Choose the reason tag.** Check whether the change fixes a defect, improves
    speed or simply reorganizes code.

    - Oxlint highlighted the wrong line — `chore(fix): oxlint wrong warning line`
    - Test discovery became faster — `chore(perf): speed up test discovery`
    - A local identifier changed — `chore: err -> error`

10. **Oxlint subjects.** Apply the naming rules above to changes in `oxlint-rules/`,
    configuration fixes and warning cleanup anywhere in the repository.
11. **Oxlint descriptions.** Explain what triggered the warning, what should happen
    and what a fresh run reported. For a new rule, include a case that should pass.
12. **Use exact names.** Quote the actual button label, field or function in the body.
13. **Name the CSS problem.** Overflow means content extends beyond its container.
    Overlap means two elements occupy the same space.
14. **Commit size by change type.** Keep one coherent task together.
    Group repetitive Oxlint cleanup by rule. If one rule affects over 100 files,
    split it into batches of roughly 100 files. Keep each batch focused on that rule.

    For component changes involving several hooks, aim for a reviewable group of
    around 20 files when it makes sense. Keep imports and their targets together.

    Ten files with the same warning usually belong in one commit. A series of
    ten single-file commits makes it harder to review the same change.

15. **No commas.** When a subject lists several unrelated changes, split the work.
    Check whether the word “and” joins two independent tasks.
16. **One commit, one area.** Every file in the commit should support the subject.
    A change to playlist tags can include the component and the test for that flow.

    ```sh
    git add -- components/SongTagsInput.tsx tests/vitest/playlists/playlistTagFlow.test.tsx
    git diff --cached --stat
    ```

    Leave unrelated player changes outside that commit. If the task spans several
    areas, use a subject that names the shared behavior.

17. **Credit the Oxlint rule.** When a rule prompted a move or rename, include
    its exact ID in the subject or the description. If the ID is too long for
    the subject, keep the short subject and put the full ID in the body.

    ```text
    chore(fix): oxlint zustand warns

    🟣 zustand-file-starts-with-use:
    - move store creation into a TypeScript module named for the hook
    - keep one store per mounted component
    ```

18. **Check the included files twice.** Review `git diff --cached --stat` and
    `git diff --cached --check` immediately before committing. Review
    `git show --stat HEAD` immediately afterward.
19. **Commit only the current task's files.** Use exact paths. Quote paths that
    contain parentheses or brackets.

    ```sh
    git add -- 'app/(site)/my-songs/components/MySongsContent.tsx'
    ```

    Avoid `git add -A` and `git add .` in a shared working tree. Where a file
    contains several people's changes, include only the relevant edits.

20. **Use `feat:` for the first implementation.** Once people can use a feature,
    a change to how it behaves usually takes `upd:`. A bug in the existing
    behavior still takes `fix:`.

    Consider the My Songs page. The page already lists songs, so a change to
    its default sort order is an update. A new helper that compares upload
    dates is an implementation detail of that update.

    | What changed | Subject |
    | --- | --- |
    | First implementation of song search | `feat: search uploaded songs` |
    | Search now includes the author | `upd: include author in song search` |
    | Old results overwrite a newer query | `fix: search shows stale results` |
    | Only the search helper moved | `chore: move song search helper` |

    The same principle applies to tests, components and stores. Creating a
    separate file for existing state does not create a new feature.

    Check the wording against the final diff. If a change began as a feature
    request but the capability already existed, describe what actually changed.
    If part of the task fixes a separate bug, keep the corresponding fix and
    its verification together.

21. **Describe exactly what disappeared.** An intentional removal and a bug
    that hides content need different subjects.

    - `-chore: temporary player logs` removes those logs on purpose.
    - `fix: tags disappear after editing` describes a bug in the edit flow.
    - `upd: shorten upload error text` changes the wording people see.

    Avoid “lose” or “lost” when the verb leaves the cause unclear. State the
    visible result and the action that triggers it.

    | Vague | Clear |
    | --- | --- |
    | `fix: lost playlist cover` | `fix: playlist cover gone after reload` |
    | `fix: lost search text` | `fix: filter clears search text` |
    | `fix: lost line breaks` | `fix: new lines gone after paste` |

    This also helps when searching history. Someone investigating tags that
    disappear on edit can find the subject without knowing the helper name.

22. **Keep the project buildable at each commit.** Include both sides of a
    move, the updated imports, relevant tests and any required configuration.

    - A type rename includes its consumers.
    - A moved test includes the corrected discovery pattern and package script.
    - A new local lint rule includes its registration and configuration.

    Use `pnpm type-check` for TypeScript changes and run the relevant isolated
    checks. Report a build result only if a build actually ran. Respect the
    project's private file and playback restrictions when choosing checks.

23. **Fold corrections into their original local commit.** A wrong label, stale
    comment, missed import or typo in a message belongs with the work it corrects.
    Preserve unrelated changes and check whether the commit has been pushed.

    On the production branch, compare the local history with its upstream.

    ```sh
    git log --oneline origin/production..HEAD
    ```

    This comparison uses the locally recorded remote branch. If the push status
    is uncertain, establish it before rewriting history.

    | Situation | Action |
    | --- | --- |
    | The latest local commit missed an import | Include it with `git commit --amend`. |
    | The latest local commit has the wrong subject | Amend the subject and review the body. |
    | An earlier local commit needs a correction | Fold it into that commit with a rebase. |
    | Other people already have the commit | Preserve the shared history and correct it separately. |

    Review the final diff and message together. An amend keeps the old message
    unless you change it. Check the type and the verification notes again.

    If the user makes a new decision after seeing the first result, that can
    be a separate commit. Rule 35 covers work that was already part of the task.

24. **Keep hook changes together.** Group related edits to the tracked
    `.githooks/commit-msg` hook and its documentation. Keep unrelated website
    changes separate. A documentation edit alone takes `docs:`.

25. **Keep the author credit accurate.** Omit AI co-author trailers.

26. **Show one path pair per move.** A `moved from:` block gives the original
    path first and the destination next. Repeat the block for a second move.

    ```text
    moved from:
    <original path>
    <destination path>
    ```

27. **Keep reasoning readable.** Break long explanations into short bullets.
    Split a line over 120 characters with 15 or more words. Preserve full paths,
    literal error messages and runnable SQL where a break would change the text.

28. **Describe the change directly.** Keep first-person narration and commentary
    about the requester out of the explanation. Use the user's exact words in
    the requested quotes. Address the user directly in the 🚨 TODO block.

29. **Remove cancelled local work from the final history.** If the whole change
    was abandoned before it was pushed, omit the abandoned change and its undo.
    This applies to explicit reverts and to later commits that silently remove
    everything the earlier one added.

    Check that both changes belong to this task. Leave independent work intact. As shorten in math.

    > "you have undo you have ammend you have rebase"

    > "so you don't need 2 commits for change and revert because it not commited"

    > "update rule 29 so it's more clear that you need to undo commit rather than creating a new one"
    > (14.12.2026)

    For example, a temporary player log is added during debugging. A separate
    commit corrects a keyboard shortcut. The temporary log is then removed.

    | Original order | Keep in the final history |
    | --- | --- |
    | Add temporary logging | No |
    | Correct the keyboard shortcut | Yes |
    | Remove temporary logging | No |

    Before editing local history, check the exact files and changes in each
    commit. A commit that also contains a real fix needs to keep that fix.

    1. Identify the local commits that introduced and removed the temporary work.
    2. Compare the net changes, including files moved or renamed in between.
    3. Preserve every independent change and its author.
    4. Remove only the cancelled changes using the appropriate local history edit.
    5. Check the resulting file contents and repeat the affected verification.

    **How this differs from rule 23**

    | Question | Rule 23 | Rule 29 |
    | --- | --- | --- |
    | What happened? | A real change needed a correction. | The entire change was withdrawn. |
    | What remains? | One corrected commit. | No commit for the withdrawn work. |
    | What is preserved? | The corrected implementation. | Independent work between the two edits. |

    Apply this only to unpushed work. A revert on a shared commit belongs in
    the history. Anyone who pulled that change needs to receive the correction.

    Verify with `git log --oneline origin/production..HEAD` on production and
    compare the resulting diff with the intended final state. A shorter log
    alone cannot prove that the correct lines survived.

30. **Keep plan details with the fix.** When a commit completes a planned fix,
    include the parts of the plan that describe the actual behavior and the
    verification. Keep the plan's own wording for the request.

    Use a real plan from `plans/` when relevant. For example,
    `plans/plan-26-ui-fixes-batch.md` covers several areas. A commit about
    player keys should include only the relevant part of that plan.

    If one plan describes one fix, the subject can use its short name with
    the numeric prefix removed. For a batch, name the specific issue fixed.

    Keep the following details together in the final description.

    1. The observed behavior and the expected behavior.
    2. The relevant work completed from the plan.
    3. Checks that were actually run, with their results.
    4. The user's wording and the identifiers needed to find this change again.

    A description for a player keyboard change might include these lines.

    ```text
    📍 Current flow: A player shortcut also runs while typing in search.
    🎯 Expected flow: Typing in search leaves playback unchanged.

    🔎 ctrl+f:
    PlayerContent
    tests/vitest/player/playerKeyboardSeek.test.tsx
    ```

    Keep intermediate commits specific to their own changes. Include plan
    details in the final commit without claiming unfinished steps are complete.
    Leave plan files in place unless their removal is part of the request.

31. **Name an actual release version when changing it.** For a deliberate
    version bump, use the version from `package.json` in the subject. A change
    to a script or dependency alone does not count as a release.

    Check the version diff before choosing the subject. Use the existing
    `v.N.N.N` format for a version with three numeric parts. The number can
    appear anywhere in the subject.

    - Example release — `upd: v.1.2.3 playlist downloads`
    - Example package script change — `chore: group vitest suites by feature`

    The example version is illustrative. Copy the actual number from the diff.

32. **Open the explanation with the right details.** Put any required 🚨 TODO
    block first, then the summary and requested wording from rule 43.
    Use the following lines for the explanation that comes next.

    | Type | What to include |
    | --- | --- |
    | `fix:` | `📍 Current flow:` and `🎯 Expected flow:` or the full error from rule 40 |
    | `style:` and `style(fix):` | `👈 BEFORE:` and `👌 AFTER:` |
    | `upd:` and code changes under `chore:` | `👈 prev:` and `👌 current:` |
    | `feat:` | The user's exact request for the capability |
    | `docs:` | What guidance changed and what was checked |

    Keep the text specific. Include one example when the distinction would
    otherwise be hard to see in the diff.

33. **New Oxlint rules use `chore:`.** The first commit for a rule should keep
    its implementation, registration, configuration, examples and tests together.
    Use the full rule ID in the body if it would make the subject too long.

    ```text
    chore: oxlint add zustand filename rule

    🟣 zustand-file-starts-with-use:
    - flag store creation in a component file
    - allow components that only read a store
    ```

    Check `oxlint-rules/index.js`, `.oxlintrc.json` and `dev_readme-oxlint.md`.
    Report an actual failing example and a nearby example that should pass.

34. **Oxlint fixes use `chore(fix): oxlint`.** This includes correcting an
    existing rule and clearing its findings in website or test files. The prefix
    stays the same for one occurrence, a group of files or a repository-wide fix.

    For the Zustand cleanup, use `chore(fix): oxlint zustand warns`.
    Record the affected rules and counts before and after the change.
    If unrelated warnings remain, state the result of the full check separately.

35. **Finish the obvious parts of a change together.** Rule 23 allows a separate
    commit for a new decision. Check whether the follow-up was already required
    to finish the original change.

    If a label now contains its own icon, remove the duplicate icon beside it.
    Check adjacent text and borders for the same problem.

    | Change | What to include |
    | --- | --- |
    | A label gains an icon | Remove the redundant icon prop. |
    | A control moves into a menu | Check the old location and keyboard access. |
    | A component gains a shared border | Check for a second border on the child. |

    If a missed part turns up after committing locally, fold it into the
    original change using rule 23. Keep independent requests separate.

36. **Verify the part you claim works.** Follow `AGENTS.md` for automatic commits
    of completed tasks. Keep intermediate edits to the same task together.

    Type checking and linting can verify code. They cannot establish whether
    a label wraps, a menu clips or a player control jumps at a particular width.

    For an isolated check, use the relevant test with mocked services. Keep
    playback silent and use the repository's existing test setup.

    If a visual check requires the user's live interface, give the exact page,
    action and expected result. Identify anything that remains unverified.
    Leave the user's desktop, editor and audio controls alone.

    For example, a width change on My Songs might need this check.

    > At the affected width, open the Playlists filter on My Songs.
    > The full menu should fit within the page and the labels should stay visible.

    Record the checks already completed separately. A passing type check
    supports a statement about types. Leave the visual result open until checked.

37. **Name what changed.** A component name followed by “polish”, “tweaks” or
    “responsive pass” leaves the visible result unclear. Name the affected
    element and the symptom. Put the exact component name in the body.

    - Vague — `upd: player responsive pass`
    - Specific — `style(fix): repeat button wraps on mobile`

    Read the subject on its own. It should say what looks different or what
    action now works. Rule 16 determines which files belong in the commit.

38. **Name the wording change.** For a label or message, quote the affected
    words in the description so the previous text remains searchable.
    Keep the subject focused on where the wording appears.

    ```text
    upd: clarify audio upload limit

    👈 prev: The message omitted the maximum file size.
    👌 current: "Audio exceeds the 50 MB upload limit."
    ```

    If a rule about wording changes, follow the Oxlint conventions in rules
    33 and 34. Include the exact input that produced the finding.

39. **Use short forms only when the meaning stays clear.** The subject has
    room for 45 characters. Put the full terms and two or three relevant
    lines from the request in the description when available.

    Keep the user's spelling in quoted text. An abbreviation in the subject
    should still be searchable by its full name in the explanation.

    > "but also add 2-3 verbatims into commit description so in this way commit description is
    > searchable"

    For example, `warns` in a short subject can stand for warnings. Include
    the exact rule name and component in the body.

    ```text
    chore(fix): oxlint zustand warns

    👈 prev: Oxlint reported a store definition in the MySongsContent component.
    👌 current: The component reads its own store from a separate module.

    🔎 ctrl+f:
    MySongsContent
    zustand-file-starts-with-use
    ```

    This is a format example. Use the actual result of the work being committed.

40. **Include the full error for a `fix:`.** If the application displayed an
    error, preserve the complete non-sensitive message so a search can find it.

    For example, the upload route can return the following message.

    ```text
    ⛔ Error: Invalid upload or replacement ID. Choose the song again.
    ```

    Keep punctuation and capitalization. The error may exceed the usual line
    length. Omit credentials, tokens and personal data from committed text.
    If the message contains private values, redact them and note the redaction.

    When there was no error text, use the observed and expected behavior.

    ```text
    📍 Current flow: Clearing the search also resets the playlist filter.
    🎯 Expected flow: Only the search text is cleared.
    ```

    Do not add a placeholder error. Performance improvements and intentional
    removals can use the description appropriate to their own change.

41. **Close the description with `🔎 ctrl+f:`.** Include the relevant component
    or module, exact function names and top-level declarations added by the
    change. Keep the spelling used in the code and include useful search terms.

    > "so expected that it will be in "🔎 ctrl+f" section ... And that should be at bottom (after everything)"

    For a change to repeat mode, a search block might look like this.

    ```text
    🔎 ctrl+f:
    store/usePlayer.ts
    usePlayer
    type RepeatMode
    function readRepeatMode
    const repeatPreferenceKey
    ```

    For documentation, the filename and relevant headings work as search terms.
    Include only names involved in the diff. Put test results before this block.

42. **Check the description yourself.** Review the wording, subject and files
    together. A periodic request for the user to grade the description is
    unnecessary.

43. **Start with the user's request.** After a required 🚨 TODO block, use one
    line for what changed. Put each relevant request directly below it as a
    short verbatim quote, keeping the user's spelling. Continue with the
    explanation for that commit type from rule 32.

    > "after that I'd write what I asked (and in general at a top firstly write what I asked for)"

    > "I mean it's better to use my verbatims there and not invent own terminology"

    ```text
    Document the subject for clearing Zustand warnings.
    - “commit is "chore(fix): oxlint zustand warns"”

    🔎 ctrl+f:
    commit-patterns.md
    Oxlint commits
    ```

    Keep private material out of quotes. Include only the parts that explain
    the change. Omit unrelated conversation and local machine details.

## 🚨 TODO — steps that need the user

Open the description with a numbered block only when something remains for
the user to do. The first lines should make the next action clear to anyone
reading the commit without opening the diff.

**Could the AI complete the step within the authorized scope?** If so, finish
it, verify the result and record what happened in the description.

| Belongs in the block | AI work to complete before committing |
| --- | --- |
| Apply a migration through the Supabase SQL editor | Run local checks and review the diff |
| Set a production secret through a hosting dashboard | Update the documented variable names |
| Change a DNS record or OAuth setting | Update references in the repository |
| Confirm a sign-in or two-factor prompt | Run the relevant isolated tests |
| Verify a setting in an account only the user controls | Check lint and type diagnostics |

Keep `git push` out of the TODO block. Omit filler entries such as
`1. nothing to do`. If every step is complete, start with the change summary.

### Write a complete step

Give the location, action and expected result in that order. Use `->` or `→`
between the parts. Number each independent action.

Example for a migration that adds playlist covers, using the statement from
[the Supabase SQL guide](./dev_readme-supabase-sql.md). This illustrates a
commit description and is only relevant when the target database needs the change.

```text
feat: playlist cover upload

🚨 TODO

1. Open the target Supabase SQL editor -> run the statement below ->
   confirm the cover_image_path column appears on 19_playlists.

ALTER TABLE public."19_playlists" ADD COLUMN IF NOT EXISTS cover_image_path TEXT NULL;
```

### Include the runnable SQL

Copy the actual statement from the change into the description. Keep the table
name, schema, column type, constraints and any required ordering intact.
A reference to the SQL guide can help explain the change, but a line number
alone leaves the reader searching for the command.

A creation script and a migration can mention the same column. A
`CREATE TABLE IF NOT EXISTS` statement can leave an existing table unchanged.
Check which statement applies to the target database before writing the step.

> "AI should just write migration directly in commit description so I copy paste it from commit description"

When several statements must run in order, keep them together. For work
involving account settings, name the setting and describe the confirmation
the user should see. Leave credentials and private values out of the message.

### Keep verification separate

A step like “open a terminal and run `pnpm test:playlist-tags`” assigns a local
check to the user. Run the check when relevant and include its result instead.

Use the commands that match the affected work. See [the test guide](./tests/README.md)
and [the Oxlint guide](./dev_readme-oxlint.md) for the full workflows.

| Change | Relevant check |
| --- | --- |
| Playlist tags | `pnpm test:playlist-tags` |
| One player suite | `pnpm exec vitest run tests/vitest/player/playerKeyboardSeek.test.tsx` |
| All Vitest suites | `pnpm test:vitest` |
| Local Oxlint rules | `node --test tests/localOxlintRules.test.mjs` |
| TypeScript | `pnpm type-check` |
| Repository lint | `pnpm lint` |
| Documentation | Check referenced paths and run `git diff --cached --check` |

When a check fails, include the command, failing file and remaining issue.
Distinguish a passing focused check from the overall result. For example,
the local rule tests may pass while `pnpm lint` reports unrelated warnings.
The lint script has a zero-warning limit.

## What the repository checks

The tracked hook is [`.githooks/commit-msg`](./.githooks/commit-msg).
Read the hook before describing a check as automatic.

- The hook checks for prohibited co-author trailers on every invocation.
- Its additional description and manual step checks run only when the hook's
  AI environment flag is set. Other invocations stop after the trailer check.
- In that mode it requires a nonempty description. It checks paths for
  environment declarations, migration directories, Supabase files, SQL files
  and SQL documentation.
- For those paths it expects a leading 🚨 TODO block. The check looks at paths,
  so review the actual changes and identify the real action before committing.
- It checks numbered items for a location requiring user access, rejects
  filler and local tasks, and checks for an arrow in the block.
- A SQL step needs a runnable statement in the description.

The subject, commit type, examples and search terms still need review.
A successful hook run alone cannot verify the meaning of the message.

### After cloning

The hook file is tracked. Git's `core.hooksPath` setting is local to the checkout.
Inspect the local setting before changing it.

```sh
git config --local --get core.hooksPath
```

To enable the repository hook in a checkout with no other hook path configured,
run the following from the repository root.

```sh
git config --local core.hooksPath .githooks
git config --local --get core.hooksPath
```

The second command should print `.githooks`. If the checkout already uses
another hook path, review that setup before replacing it.

### Where to find the rules

| File | Purpose |
| --- | --- |
| [`AGENTS.md`](./AGENTS.md) | Task scope, verification and automatic commits |
| [`commit-patterns.md`](./commit-patterns.md) | Subject, description and manual steps |
| [`.githooks/commit-msg`](./.githooks/commit-msg) | Git message checks |
| [`package.json`](./package.json) | Project commands |
| [`.oxlintrc.json`](./.oxlintrc.json) | Enabled Oxlint rules and severity |
