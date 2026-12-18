"use strict"

const { getComponentName } = require("./utils/componentFunctions")

module.exports = {
  "no-endless-consts-fns-blob": {
    meta: {
      type: "suggestion",
      docs: { description: "Split components with too many local declarations by responsibility" },
      schema: [{
        type: "object",
        properties: { maxDeclarations: { type: "integer", minimum: 1 } },
        additionalProperties: false,
      }],
      messages: {
        tooManyDeclarations:
          "{{component}} has {{count}} local declarations (limit {{limit}}). Move related state, calculations, and handlers into focused hooks or helpers.",
      },
    },
    create(context) {
      const { maxDeclarations = 10 } = context.options[0] ?? {}

      function check(node) {
        if (node.body.type !== "BlockStatement") return
        const component = getComponentName(node, context)
        if (!component) return

        const declarations = node.body.body.flatMap(statement => {
          if (statement.type === "VariableDeclaration") return statement.declarations
          if (statement.type === "FunctionDeclaration") return [statement]
          return []
        })
        if (declarations.length <= maxDeclarations) return

        context.report({
          node: declarations[maxDeclarations],
          messageId: "tooManyDeclarations",
          data: { component, count: declarations.length, limit: maxDeclarations },
        })
      }

      return { FunctionDeclaration: check, FunctionExpression: check, ArrowFunctionExpression: check }
    },
  },
}
