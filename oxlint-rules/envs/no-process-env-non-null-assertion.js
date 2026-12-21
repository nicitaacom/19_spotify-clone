"use strict"

module.exports = {
  "no-process-env-non-null-assertion": {
    meta: {
      type: "problem",
      docs: { description: "disallow non-null assertions on environment variables" },
      schema: [],
      messages: {
        noNonNullAssertion: 'Remove the non-null assertion from {{read}} and handle a missing value if needed.',
      },
    },
    create(context) {
      return {
        "TSNonNullExpression > MemberExpression[object.object.name='process'][object.property.name='env'][object.computed=false]"(node) {
          context.report({
            node: node.parent,
            messageId: "noNonNullAssertion",
            data: { read: context.sourceCode.getText(node) },
          })
        },
      }
    },
  },
}
