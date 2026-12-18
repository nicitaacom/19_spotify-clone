"use strict"

// A 2+-space run inside a `//` or `/* */` comment is usually leftover manual column-alignment
// ("CHECK 1 TITLE READS PLAN   the first line...   fixable") - lines up in ONE editor/font, drifts
// in every other one (a proportional font, a narrower diff pane, a different tab width). Flag it
// so a comment collapses to single spaces.
//
// Found 15.09.2026 after this rule's own `--fix` mangled real repo files six separate times while
// this exact file was being fixed - BLAST_TIERS.ts / AI_NICHE_LADDERS.ts (a key<gap>description
// table), a JSDoc `@param` block (one tag's own name is shorter than its neighbor, so only ITS
// line needs the gap to line the dashes up), a code-example block with trailing `// comment`
// columns, an ASCII arrow diagram, and more - every attempt at "2+ lines in this comment each
// have their OWN gap" kept missing some form of real alignment, because plenty of real alignment
// only needs a gap on ONE of the 2+ lines being aligned (the SHORTER one).
//
// The bar that actually held after all six: a MULTI-LINE comment block is never auto-fixed, full
// stop - once real formatting spans more than one physical line, this rule has no way to
// distinguish "one of these lines has a stray extra space" from "these lines are a column, an
// ASCII diagram, or aligned trailing comments" without understanding the shape, which changes
// every time. Only a comment that is ONE line long, on its own (no adjacent comment lines above
// or below it - groupCommentsIntoBlocks() below decides that), still gets checked and fixed - a
// genuinely isolated `// something  should be here` typo has no alignment to break.
//
// A JSDoc continuation line's OWN indentation - `* {` then `*   "key": value,` - the 2+ spaces
// right after the leading `*` are the JSON/object example's own nesting, not a mid-line gap.
// stripLeadingForLine() strips the `* ` (or `*`) prefix as part of "leading" before checking, same
// as it already stripped a line's raw leading whitespace - kept even though multi-line blocks are
// now skipped outright, since a ONE-line `/* ... */` can still open with `* `.
function stripLeadingForLine(line) {
  const leadingWhitespace = /^\s*/.exec(line)[0]
  const rest = line.slice(leadingWhitespace.length)
  // a JSDoc continuation line's own "* " (or bare "*") - its OWN indentation after this is still
  // "leading" for the purpose of this rule, same reasoning as the raw-whitespace strip above
  const starMatch = /^\*\s*/.exec(rest)
  return starMatch ? leadingWhitespace + starMatch[0] : leadingWhitespace
}

function contentOf(line) {
  const leading = stripLeadingForLine(line)
  return line.slice(leading.length)
}

function collapseDoubleSpaces(line) {
  const leading = stripLeadingForLine(line)
  return leading + line.slice(leading.length).replace(/ {2,}/g, " ")
}

function hasDoubleSpaceRun(line) {
  return / {2,}/.test(contentOf(line))
}

// A `/* */` Block comment already IS one block (its own .value has every physical line, "\n"
// joined) - true even for a ONE-line `/* ... */`, which still counts as a single-line block below.
// A run of `//` Line comments on CONSECUTIVE source lines is grouped into one block too - so a
// 4-row `//` table (4 separate AST comment nodes, one physical line each) is recognized as one
// 4-line block instead of 4 unrelated 1-line ones. Two Line comments break the run the moment a
// line-number gap appears (code, a blank line, or anything else sitting between them).
function groupCommentsIntoBlocks(comments) {
  const blocks = []
  let currentRun = null

  for (const comment of comments) {
    if (comment.type !== "Line") {
      blocks.push([comment])
      currentRun = null
      continue
    }
    if (currentRun && comment.loc.start.line === currentRun[currentRun.length - 1].loc.end.line + 1) {
      currentRun.push(comment)
    } else {
      currentRun = [comment]
      blocks.push(currentRun)
    }
  }
  return blocks
}

module.exports = {
  "no-double-spaces-in-commented-line": {
    meta: {
      type: "suggestion",
      fixable: "code",
      docs: {
        description: "no 2+ consecutive spaces inside a comment, beyond its own leading indentation",
      },
      schema: [],
      messages: {
        doubleSpace:
          "this comment has a multi-space gap mid-line - collapse to one space (only checked when the comment is a single line on its own - a multi-line block is left alone, it may be intentional alignment)",
      },
    },
    create(context) {
      return {
        Program() {
          const sourceCode = context.sourceCode ?? context.getSourceCode()
          const blocks = groupCommentsIntoBlocks(sourceCode.getAllComments())

          for (const block of blocks) {
            // every physical line across every comment in this block, in source order - a Block
            // comment's own .value already holds several via "\n", a Line-comment run holds one
            // .value per comment instead, so both shapes flatten to the same "lines of this block"
            const lines = block.flatMap(comment => comment.value.split("\n"))
            // a block spanning 2+ physical lines is never auto-fixed - see the file header comment
            if (lines.length >= 2) continue
            if (!lines.some(hasDoubleSpaceRun)) continue

            const comment = block[0]
            const commentLines = comment.value.split("\n")
            const delimiter = comment.type === "Line" ? "//" : "/*"
            const closer = comment.type === "Line" ? "" : "*/"
            const fixedValue = commentLines.map(collapseDoubleSpaces).join("\n")

            context.report({
              node: comment,
              messageId: "doubleSpace",
              fix(fixer) {
                return fixer.replaceTextRange(comment.range, `${delimiter}${fixedValue}${closer}`)
              },
            })
          }
        },
      }
    },
  },
}
