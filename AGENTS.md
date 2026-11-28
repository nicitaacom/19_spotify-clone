Whenever asked to commit, read `commit-patterns.md` before creating the commit and follow its
subject and description requirements.

Automatically commit completed task changes. If a requested change updates work already committed,
amend the latest commit or use a rebase to fold the change into an earlier commit. Preserve unrelated
work.

Only show an auto-commit block when you made a commit. Indent each commit entry by four spaces,
and put the complete block in a fenced `text` block so Markdown preserves that indentation. Use four
literal space characters before every commit entry; do not rely on indentation outside a code fence.
Check that the rendered entry visibly starts with four spaces. For example:

```text
**🏁 auto-commit:** Auto-committed: 2
    fix: block (2026-10-08_at_21-50)
```
