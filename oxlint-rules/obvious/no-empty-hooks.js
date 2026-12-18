"use strict"

// export const useSetSelectedNtfcnEnvsGroup = () => {} - a hook with a completely empty body does
// nothing, ever - it's either a stub someone forgot to fill in, or work that was already migrated
// out and the empty shell never got deleted. Either way it's a real bug, not a style nit: every
// call site thinks something happens here, and nothing does. Error, not warn - see
// dev_readme-code-patterns.md's Naming conventions section for what useSetXxx/useXxxHandlers/
// useAutoUpdateXxx (3-hooks) are actually supposed to do.
//
// Bad:
//   export const useSetSelectedNtfcnEnvsGroup = () => {}
// Good:
//   export const useSetSelectedNtfcnEnvsGroup = () => { /* real body, or delete it + its call sites */ }
function isHookName(name) {
  return /^use[A-Z]/.test(name)
}

function isEmptyBlockBody(body) {
  return body?.type === "BlockStatement" && body.body.length === 0
}

module.exports = {
  "no-empty-hooks": {
    meta: {
      type: "problem",
      docs: {
        description: "disallow a useXxx hook whose body is completely empty - an empty stub, not real behavior",
      },
      schema: [],
      messages: {
        emptyHook: '"{{name}}" has a completely empty body - every call site expects this hook to do something, and it does nothing.',
      },
    },
    create(context) {
      function checkFunction(name, body, node) {
        if (!isHookName(name)) return
        if (!isEmptyBlockBody(body)) return
        context.report({ node, messageId: "emptyHook", data: { name } })
      }

      return {
        FunctionDeclaration(node) {
          if (node.id) checkFunction(node.id.name, node.body, node)
        },
        VariableDeclarator(node) {
          if (node.id.type !== "Identifier") return
          const init = node.init
          if (init?.type !== "ArrowFunctionExpression" && init?.type !== "FunctionExpression") return
          checkFunction(node.id.name, init.body, node)
        },
      }
    },
  },
}
