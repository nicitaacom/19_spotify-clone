"use strict"

// "1 action(s) failed", "<p>{count} item(s)</p>" - the count is already in hand at the moment the
// text is built, so the code knows whether it is 1 or 5. Writing "(s)" hands that decision to the
// reader, who then reads a form no person writes.
//
// Bad:
//   throw new Error(`${failedContexts.length} action(s) failed`)
//   <p>{count} item(s)</p>
//   toast.show("error", `${n} email(s) not sent`, "")
// Good:
//   throw new Error(`${failedContexts.length === 1 ? "1 action" : `${failedContexts.length} actions`} failed`)
//   <p>{count} {count === 1 ? "item" : "items"}</p>
//
// Fires on text a person reads on screen:
//   1. JSX text between tags - <p>3 item(s)</p>
//   2. a string/template literal anywhere - error messages, toasts, thrown Errors, labels
//
// "(s)" inside a REGEX is untouched - `/(s)/` is a capture group, not a word. Only string and JSX
// text nodes are read, so a regex literal never reaches this rule.

// The hedge itself: "(s)" and "(es)", the 2 forms this codebase has used. Case-insensitive so
// "ITEM(S)" in an uppercase label is caught too.
const PLURAL_HEDGE = /\(e?s\)/i

// The character right before "(s)" has to be a letter - "action(s)" is the hedge, while "(s)" on
// its own after a space or a digit is something else entirely (a step marker, a footnote).
const HEDGE_AFTER_WORD = /[A-Za-z]\(e?s\)/i

function findPluralHedge(text) {
  if (!HEDGE_AFTER_WORD.test(text)) return null
  return PLURAL_HEDGE.exec(text)?.[0] ?? null
}

module.exports = {
  "no-plural-hedge": {
    meta: {
      type: "problem",
      docs: {
        description: 'require picking the singular or plural word from the count instead of writing "(s)"',
      },
      schema: [],
      messages: {
        pluralHedge:
          'Text "{{text}}" writes "{{hedge}}" instead of picking the word. The count is known where this is built - read it: count === 1 ? "item" : "items".',
      },
    },
    create(context) {
      function reportIfHedged(node, text) {
        const hedge = findPluralHedge(text)
        if (!hedge) return
        const forReport = text.trim().length > 70 ? `${text.trim().slice(0, 70)}...` : text.trim()
        context.report({ node, messageId: "pluralHedge", data: { text: forReport, hedge } })
      }

      return {
        // <p>3 item(s)</p> - the text sitting between the tags
        JSXText(node) {
          reportIfHedged(node, node.value)
        },
        Literal(node) {
          if (typeof node.value !== "string") return
          reportIfHedged(node, node.value)
        },
        // `${count} item(s)` - each text chunk between the ${} holes is read on its own
        TemplateLiteral(node) {
          for (const quasi of node.quasis) {
            const text = quasi.value.cooked
            if (text) reportIfHedged(quasi, text)
          }
        },
      }
    },
  },
}
