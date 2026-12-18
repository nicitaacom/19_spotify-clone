"use strict"

// A function returned by a call must be assigned a name before it is called.
// Bad:  handleDelete(something)(id)
// Good: const deleteItem = handleDelete(something); deleteItem(id)
// Not reported: an empty call that only passes type arguments - zustand's create<TStore>()(set => ...) exists only so
// TS infers the store type, so a name for create<TStore>() holds nothing the line does not already show (82 stores)
const WRAPPERS = new Set(["ChainExpression", "TSAsExpression", "TSTypeAssertion", "TSNonNullExpression", "TSInstantiationExpression"])

function isTypeOnlyCall(call) {
  return call.arguments.length === 0 && Boolean(call.typeArguments ?? call.typeParameters)
}

module.exports = {
  "no-call-result-call": {
    meta: {
      type: "suggestion",
      docs: { description: "disallow calling the result of another call directly" },
      schema: [],
      messages: { noCallResultCall: "Assign the returned function to a named variable before calling it." },
    },
    create(context) {
      return {
        CallExpression(node) {
          let callee = node.callee
          while (WRAPPERS.has(callee.type)) callee = callee.expression
          if ((callee.type === "CallExpression" && !isTypeOnlyCall(callee)) || callee.type === "NewExpression") {
            context.report({ node, messageId: "noCallResultCall" })
          }
        },
      }
    },
  },
}
