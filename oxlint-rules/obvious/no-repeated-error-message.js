"use strict"

// One catch block, one error message. Writing the SAME error-message expression twice inside one catch -
// once for setLocalError and again inside the toast's template literal - computes the same value twice and
// leaves two places to edit: change the shape in one of them and the two lines quietly tell the user two
// different things. docs/code-patterns/hook-set.md already writes it the right way, as one const.
//
// Bad:
//   } catch (error) {
//     setLocalError(error instanceof Error ? error.message : String(error))
//     toast.show("error", "Failed", `Please retry. ${error instanceof Error ? error.message : String(error)}`)
//   }
// Good:
//   } catch (error) {
//     const errorMessage = error instanceof Error ? error.message : String(error)
//     setLocalError(errorMessage)
//     toast.show("error", "Failed", `Please retry. ${errorMessage}`)
//   }
//
// The suggested name is errorMessage, not errorMsg - hook-set.md's own example uses that spelling, and
// no-vague-ctx-idx-names rejects shortened ones.
//
// A bare "error.message" repeated in one catch is NOT this rule's concern (Nikita, 2026-08-10: "if it's only
// const errorMessage = error.message then it doesn't make sense - then this rule should NOT apply"). Reading
// one property twice computes nothing twice and has no shape to drift out of sync - a const there just adds
// a line. Only an expression that DECIDES the message (the instanceof ternary) is worth naming once.
//
// Counted per catch block, never across two of them: two different catches each computing their own message
// is two different errors, not a repeat. A nested catch inside this one owns its own param, so this rule
// stops at its boundary and reports on that nested catch separately.

const MAX_SNIPPET_LENGTH = 60

// The AST walk skips the "parent" back-reference (walking it loops forever) and stops at a nested
// CatchClause - that inner block gets visited as its own CatchClause by the rule itself.
function walkOwnCatchBody(node, visit) {
  if (!node || typeof node.type !== "string") return
  if (node.type === "CatchClause") return
  visit(node)
  for (const key of Object.keys(node)) {
    if (key === "parent") continue
    const value = node[key]
    if (Array.isArray(value)) value.forEach(child => walkOwnCatchBody(child, visit))
    else if (value && typeof value.type === "string") walkOwnCatchBody(value, visit)
  }
}

function isMessageMemberOfParam(node, paramName) {
  return (
    node.type === "MemberExpression" &&
    !node.computed &&
    node.object.type === "Identifier" &&
    node.object.name === paramName &&
    node.property.type === "Identifier" &&
    node.property.name === "message"
  )
}

// "error instanceof Error ? error.message : String(error)" and every near-variant of its false branch
// ("Unknown error", JSON.stringify(error), ...) - the test plus the .message branch is what identifies it,
// the false branch is free. Two variants that differ there never group together anyway: grouping is by the
// expression's own source text, so only a genuine character-for-character repeat is reported.
function isErrorMessageTernary(node, paramName) {
  if (node.type !== "ConditionalExpression") return false
  const { test, consequent } = node
  const isInstanceOfErrorTest =
    test.type === "BinaryExpression" &&
    test.operator === "instanceof" &&
    test.left.type === "Identifier" &&
    test.left.name === paramName &&
    test.right.type === "Identifier" &&
    test.right.name === "Error"
  return isInstanceOfErrorTest && isMessageMemberOfParam(consequent, paramName)
}

function normalizeExpressionText(text) {
  return text.replace(/\s+/g, " ").trim()
}

function toSnippet(text) {
  return text.length > MAX_SNIPPET_LENGTH ? `${text.slice(0, MAX_SNIPPET_LENGTH)}…` : text
}

module.exports = {
  "no-repeated-error-message": {
    meta: {
      type: "suggestion",
      docs: {
        description:
          "disallow writing the same error-message expression twice inside one catch block - define it once as const errorMessage and reuse it",
      },
      schema: [],
      messages: {
        repeatedErrorMessage:
          '"{{snippet}}" is written {{count}} times in this catch block. Define it once above them - const errorMessage = {{snippet}} - and pass errorMessage to each.',
      },
    },
    create(context) {
      const sourceCode = context.sourceCode ?? context.getSourceCode()

      return {
        CatchClause(node) {
          if (!node.param || node.param.type !== "Identifier") return
          const paramName = node.param.name

          const occurrencesByText = new Map()

          walkOwnCatchBody(node.body, candidate => {
            if (!isErrorMessageTernary(candidate, paramName)) return
            const text = normalizeExpressionText(sourceCode.getText(candidate))
            const occurrences = occurrencesByText.get(text) ?? []
            occurrences.push(candidate)
            occurrencesByText.set(text, occurrences)
          })

          for (const [text, occurrences] of occurrencesByText) {
            if (occurrences.length < 2) continue
            // the FIRST one is where the const belongs, so every one after it is what has to change
            occurrences.slice(1).forEach(repeated => {
              context.report({
                node: repeated,
                messageId: "repeatedErrorMessage",
                data: { snippet: toSnippet(text), count: String(occurrences.length) },
              })
            })
          }
        },
      }
    },
  },
}
