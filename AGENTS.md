Use the edit tool (`apply_patch`) to make file changes. Do not use Python scripts to edit files.

Before every commit, including automatic commits, amendments, and rebases, read `commit-patterns.md`
and follow its subject and description requirements.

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
