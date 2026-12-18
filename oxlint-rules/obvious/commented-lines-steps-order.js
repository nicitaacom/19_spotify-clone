"use strict"

const { DID_YOU_MEAN_EMOJI } = require("../utils/messages")

// We have long file - we have comments in this file like - "// 1. store hooks",
// "// 2. refs & helpers", ... - so those numbers should go in correct order 1 2 3 instead of 1 3 4.
//  A gap in them means a step was deleted and nobody renumbered, and the reader is left hunting for a step 15 that no longer
// exists. Three things are checked, all on the same numbered-comment shape:
//
//   1. the number runs in order with no gap - the step after "// 14." is "// 15.", never "// 16."
//      ("// 1." always opens a fresh run - one file often holds one numbered sequence per function)
//   2. the separator is a dot - "// 15)" reads as something else entirely
//   3. there IS a description - "// 15." alone says nothing about what happens below it
//
// Bad (EmailBodySection.tsx, after step 15's helper was deleted):
//   // 14. formatting helper - toggle format on/off
//   // 16. add hyperlink
// Bad (wrong separator, and nothing after it):
//   // 15)
// Good:
//   // 14. formatting helper - toggle format on/off
//   // 15. add hyperlink
//
// The FIRST numbered comment in a file sets the baseline - a file is free to start its steps
// wherever it wants, only the run from there on has to be gapless. Not autofixable: renumbering one
// step shifts every step below it, and this codebase's own comments cross-reference step numbers by
// hand ("see step 12"), so a text rewrite here would quietly break those references.
// Only a dot or a bracket counts as a step separator. A dash or a colon would swallow arithmetic
// written in a comment - "6 - 4 = 2" in a rule's own worked example reads as step 6 otherwise,
// which then throws off every real step number after it.
const STEP_COMMENT_PATTERN = /^(\d{1,3})\s*([.)])(\s+\S.*|\s*)$/

module.exports = {
  "commented-lines-steps-order": {
    meta: {
      type: "suggestion",
      docs: {
        description:
          "require a file's numbered step comments to run in order with no gaps, to use a dot after the " +
          "number, and to actually describe the step",
      },
      schema: [],
      messages: {
        stepOutOfOrder:
          `Step comment "{{number}}." comes right after "{{previous}}." - steps run in order with no gaps. ` +
          `${DID_YOU_MEAN_EMOJI}Did you mean "{{expected}}. {{description}}", or did a step get deleted without renumbering?`,
        stepSeparator:
          `Step comment "{{number}}{{separator}}" separates the number with "{{separator}}" - every other step ` +
          `in this codebase uses a dot. Write "{{number}}." instead.`,
        stepEmptyDescription:
          `Step comment "{{number}}." has nothing after the number - a step number is a table of contents entry, ` +
          `so it has to say what the step below it does.`,
      },
    },
    create(context) {
      const sourceCode = context.sourceCode ?? context.getSourceCode()

      return {
        Program() {
          let previousNumber = null

          for (const comment of sourceCode.getAllComments()) {
            if (comment.type !== "Line") continue
            const match = STEP_COMMENT_PATTERN.exec(comment.value.trim())
            if (!match) continue

            const number = Number(match[1])
            const separator = match[2]
            const description = match[3].trim()

            if (separator !== ".") {
              context.report({ node: comment, messageId: "stepSeparator", data: { number, separator } })
            }
            if (!description) {
              context.report({ node: comment, messageId: "stepEmptyDescription", data: { number } })
            }
            // "// 1." always opens a fresh run - one file often holds several independent numbered
            // sequences, one per function, and the second one restarting at 1 is not a gap
            if (number !== 1 && previousNumber !== null && number !== previousNumber + 1) {
              context.report({
                node: comment,
                messageId: "stepOutOfOrder",
                data: { number, previous: previousNumber, expected: previousNumber + 1, description },
              })
            }

            previousNumber = number
          }
        },
      }
    },
  },
}
