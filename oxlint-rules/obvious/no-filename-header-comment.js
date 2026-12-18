"use strict"

// A leftover artifact from renaming/copy-pasting a file: a `//` comment whose ENTIRE text is just a
// relative file path (e.g. "store/bulkCheckStore.ts") - not real documentation, just cruft naming
// the file's own (often already-outdated) path. Autofixed by deleting the comment line entirely.
//
// Bad (app/(dnc)/dnc/store/useDNCStore.ts):
//   import { persist, subscribeWithSelector } from "zustand/middleware"
//   // store/bulkCheckStore.ts
//   // store/bulkCheckStore.ts
//   import { create } from "zustand"
// Good:
//   import { persist, subscribeWithSelector } from "zustand/middleware"
//   import { create } from "zustand"
//
// An INDENTED path comment is the opposite thing - a worked example inside a header block, exactly
// like the 4 lines right above this one, or every "Bad:"/"Good:" path in the other rule files here.
// Real cruft is pasted at column 0 (`// store/bulkCheckStore.ts`); an example is written 2+ spaces
// in, under the label it belongs to. Deleting those would strip the rules' own documentation, which
// is worse than the cruft this rule exists to remove - and `--fix` would do it silently.
const FILE_PATH_COMMENT_PATTERN = /^[\w./-]+\.(ts|tsx|js|jsx)$/
const EXAMPLE_INDENT_PATTERN = /^\s{2,}/

module.exports = {
  "no-filename-header-comment": {
    meta: {
      type: "suggestion",
      fixable: "code",
      docs: {
        description:
          "disallow a // comment whose entire text is just a relative file path - leftover cruft from a rename/copy-paste, not real documentation",
      },
      schema: [],
      messages: {
        filenameHeaderComment:
          '"// {{text}}" is just a file path, not documentation - looks like leftover cruft from a rename or copy-paste. Remove it.',
      },
    },
    create(context) {
      const sourceCode = context.sourceCode ?? context.getSourceCode()

      return {
        Program() {
          for (const comment of sourceCode.getAllComments()) {
            if (comment.type !== "Line") continue
            if (EXAMPLE_INDENT_PATTERN.test(comment.value)) continue
            const text = comment.value.trim()
            if (!FILE_PATH_COMMENT_PATTERN.test(text)) continue

            context.report({
              node: comment,
              messageId: "filenameHeaderComment",
              data: { text },
              fix(fixer) {
                const start = sourceCode.getIndexFromLoc({ line: comment.loc.start.line, column: 0 })
                const end = comment.range[1]
                // delete the trailing newline too, so it doesn't leave a blank line behind
                const nextChar = sourceCode.getText().slice(end, end + 1)
                const endWithNewline = nextChar === "\n" ? end + 1 : end
                return fixer.removeRange([start, endWithNewline])
              },
            })
          }
        },
      }
    },
  },
}
