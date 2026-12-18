Use the edit tool (`apply_patch`) to make file changes. Do not use Python scripts to edit files.

- Before sending a chat reply, save the full draft to `/tmp/hot-delivery-response-draft.txt`, run the repository wording rule from `tests/utils/lint/rules/no-banned-words.js` against it, revise until it passes, and send only the checked text.

## Check scope and side effects before acting

Before choosing a fix, identify what the user asked to change and what else the action could affect.
An action can achieve the requested result and still be the wrong fix. Choose the smallest
reversible action that fixes the cause within the authorized scope. Consider the effects of
testing, retrying, and undoing it too. If the in-scope options are exhausted and the remaining
action could cause harm or significantly affect anything outside scope, explain the consequence
and get explicit permission before acting.

When a matching rule treats different characters or spellings as equivalent, consider comparable
cases before deciding where to stop. Ask the user which related cases to include when the choice
would change results. For example, a request to match Cyrillic `е` and `ё` raises the question of
whether German `ä`, `ö`, and `ü` should also match plain vowels or alternate spellings. Consider
the effect on search and duplicate detection separately.

Keep helpers private when their callers are in one module. Before adding an export, check
whether the callers belong in the same module or can use an existing function. Share one
implementation when independent modules need the same behavior.

### Examples from the user

> bro whole world not ends on that fixing pattern so I don't hear music every time you make a change
> you muted browser but not considered if it's right fix

> also you not fixed pattern
> I asked to NOT play music on THIS website not on EVERY website

> you enable music without asking if it's right or wrong or may cause ear damadge and which may require some help in hospital

> it's as if I ask you to make money you would kill people just because it makes money without asking if it's right or wrong

> that paperclips analogy - you would just demolish my car just to make paperclips without asking if it's right - whole world not ends on paperclips

> 1. export function musicTextPattern
> pointless export used in 2 places only
>
> 2. why you not considered german a u o
> why you stopped here?
> not asked right
> why you not asked if I want that or not?

For app-specific playback issues, work on the app's player and verify with mocked audio or an
isolated test. Changing files can refresh an open development tab. If that could start music,
develop and test in a separate checkout. Ask before changing browser or system audio. If music
is playing while Chrome is muted, unmuting it can suddenly play that music at full volume, even
from other tabs. Check for that risk before undoing an audio change too.

Before every commit, including automatic commits, amendments, and rebases, read `commit-patterns.md`
and follow its subject and description requirements.

Reserve `fix:` for bugs that affect app users. Use `chore:` for internal cleanup that leaves
app behavior unchanged. Start every Oxlint fix with `chore(fix): oxlint`, including warning
cleanup in app files. Use `chore(fix): oxlint zustand warns` for the Zustand cleanup.
For a new Oxlint rule, use `chore:`, for example `chore: oxlint add zustand filename rule`.

Automatically commit completed task changes. Put separate, unrelated changes in separate commits.
If a requested change updates the same work already committed, amend that commit or use a rebase to
fold the change into it. Preserve unrelated work and commits.

Only show an auto-commit block when you made a commit. Indent each commit entry by four spaces,
and put the complete block in a fenced `text` block so Markdown preserves that indentation. Use four
literal space characters before every commit entry; do not rely on indentation outside a code fence.
Check that the rendered entry visibly starts with four spaces. For example:

```text
**🏁 auto-commit:** Auto-committed: 2
    fix: block (2026-10-08_at_21-50)
```
