"use strict"

module.exports = {
  "no-pointless-try-catch": {
    meta: {
      type: "problem",
      docs: { description: "Require catch blocks to do more than discard or immediately rethrow an error" },
      schema: [],
      messages: {
        empty: "This catch discards the failure. Handle it explicitly or let it reach the caller.",
        rethrow: "This catch only rethrows the same error. Remove the catch and let the error propagate.",
      },
    },
    create(context) {
      return {
        CatchClause(node) {
          const statements = node.body.body
          // `catch { // not JSON - the raw text stays }` names why the failure is let go - a decision, not a discard
          const hasReasonComment = context.sourceCode.getCommentsInside(node.body).length > 0
          if (statements.length === 0 && !hasReasonComment) {
            context.report({ node, messageId: "empty" })
            return
          }
          const statement = statements[0]
          if (statements.length === 1 && node.param?.type === "Identifier" &&
              statement.type === "ThrowStatement" && statement.argument?.type === "Identifier" &&
              statement.argument.name === node.param.name)
            context.report({ node, messageId: "rethrow" })
        },
      }
    },
  },
}
