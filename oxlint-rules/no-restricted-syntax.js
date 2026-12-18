"use strict"

// Keep the selector from the client-only restriction, including optional calls.
module.exports = {
  "no-restricted-syntax": {
    meta: {
      type: "problem",
      schema: [],
      messages: {
        readJsonBody: 'Read the body with readJsonBody(response, action) from libs/errorText.ts - response.json() on an HTML page shows "Unexpected token \'<\'" to the user.',
      },
    },
    create(context) {
      return {
        "CallExpression[callee.property.name='json'][arguments.length=0]"(node) {
          context.report({ node, messageId: "readJsonBody" })
        },
      }
    },
  },
}
