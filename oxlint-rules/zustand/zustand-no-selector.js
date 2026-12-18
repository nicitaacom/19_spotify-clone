"use strict"

const { getStoreHooks } = require("../utils/zustandFiles")

// Zustand selector-style usage (useStore(state => state.value)) is banned in this codebase -
// always destructure the whole store instead:
//   .tsx components: const { value, action } = useStore()
//   .ts (non-component) files: const { value, action } = useStore.getState()
// Logic a component wants from the store (a find by id, a fallback) becomes a METHOD on the store,
// destructured like any other value - never a callback computing it at the call site.
//
// Share store detection with zustand-destructure, including hook files outside store/.
//
// A disable directive naming this rule is reported too - "the row re-renders less" never made a
// selector OK here (29.09.2026, his own words: "don't do that ... never, that's bad"). No
// exception for a per-row list membership check either - Nikita, 30.09.2026, on that exact shape:
// destructure `selectedEmailIds` whole, then `.includes(email.id)` on its own line below.
//
// 👎 Bad (a selector picks one slice):
//                                  🔻🔻🔻🔻🔻🔻🔻🔻🔻🔻🔻🔻🔻🔻🔻🔻🔻
//   const userTimezone = useUserTimezone(state => state.userTimezone)
// 👎 Bad (logic inside the selector):
//   const suggestedMetricName = useMetricsStore(state =>
//     state.metrics.find(metric => metric.id === decision.suggested_metric_id)?.name ?? "unknown metric",
//   )
// 👎 Bad (per-row membership check inside the selector):
//   const isSelected = useEmailsStore(state => state.selectedEmailIds.includes(email.id))
// 👍 Good:
//   .tsx: const { userTimezone } = useUserTimezone()
//   .ts:  const { userTimezone } = useUserTimezone.getState()
//   logic -> a store method: getMetricById: metricId => get().metrics.find(metric => metric.id === metricId)
//         const { getMetricById } = useMetricsStore()
//   is this row selected -> const { selectedEmailIds } = useEmailsStore()
//                           const isSelected = selectedEmailIds.includes(email.id)
const DISABLE_THIS_RULE = /oxlint-disable(?:-next-line|-line)?\b[^\n]*\bzustand-no-selector\b/

module.exports = {
  "zustand-no-selector": {
    meta: {
      type: "suggestion",
      docs: {
        description:
          "disallow zustand selector-style usage (useStore(state => state.value)) - destructure the whole store instead",
      },
      schema: [],
      messages: {
        noSelector:
          '"{{name}}" is a Zustand store hook from "{{source}}" - don\'t select a slice with a callback. Destructure the whole store instead: "const { value } = {{name}}()" in a component, or "{{name}}.getState()" in a non-component file. Logic (a find, a fallback) goes into a store method you destructure the same way.',
        noDisable:
          'a disable does not make a zustand selector OK here - destructure the store instead ("const { value } = useStore()"), and put any lookup in a store method (getMetricById on useMetricsStore). Delete this line once the selector below is gone.',
      },
    },
    create(context) {
      const storeHookImports = getStoreHooks(context)
      return {
        Program() {
          const sourceCode = context.sourceCode
          for (const comment of sourceCode.getAllComments()) {
            if (DISABLE_THIS_RULE.test(comment.value)) context.report({ loc: comment.loc, messageId: "noDisable" })
          }
        },
        CallExpression(node) {
          if (node.callee.type !== "Identifier") return
          const name = node.callee.name
          if (!storeHookImports.has(name)) return
          if (node.arguments.length === 0) return

          const firstArg = node.arguments[0]
          if (firstArg.type !== "ArrowFunctionExpression" && firstArg.type !== "FunctionExpression") return

          context.report({
            node,
            messageId: "noSelector",
            data: { name, source: storeHookImports.get(name) },
          })
        },
      }
    },
  },
}
