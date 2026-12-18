"use strict"

const { getFunctionName, nearestEnclosingFunction } = require("../utils/componentFunctions")
const { getStoreHooks } = require("../utils/zustandFiles")

// In a hook (`useXxx`), a zustand `.getState()` read sitting directly in the hook's own body -
// not nested inside a callback/effect - should be the reactive `useStore()` call instead. The
// hook's own top level already re-renders on every store update, so reaching for `.getState()`
// there throws that reactivity away for no reason. `.getState()` still belongs inside a callback
// (`useCallback`/`useEffect`/a returned handler) - those each run on their own condition, not on
// every render, so a one-off read there is the correct call - e.g. reading the store's current
// value inside a `useEffect` right before a `setState()` call, instead of the value read when the
// effect was set up, without adding that value to the deps array (which would re-run the effect
// on every change instead of once).
//
// Bad (top of the hook body - this hook never re-renders when scheduledDate changes):
// ```
// function useScheduleEmailModalHandlers() {
//   const { scheduledDate } = useScheduleEmailModal.getState()
//   ...
// }
// ```
// Good (reactive read at the top):
// ```
// function useScheduleEmailModalHandlers() {
//   const { scheduledDate } = useScheduleEmailModal()
//   ...
// }
// ```
// Good (.getState() inside a callback - a one-off read on its own condition, not a render):
// ```
// function useScheduleEmailModalHandlers() {
//   const handleSchedule = useCallback(() => {
//     const { scheduledDate } = useScheduleEmailModal.getState()
//     ...
//   }, [])
// }
// ```

const REACT_HOOK_NAME = /^use[A-Z]/

function isGetStateCall(node, storeHookLocalNames) {
  if (node.type !== "CallExpression") return false
  const callee = node.callee
  if (callee.type !== "MemberExpression") return false
  if (callee.property.type !== "Identifier" || callee.property.name !== "getState") return false
  return callee.object.type === "Identifier" && storeHookLocalNames.has(callee.object.name)
}

module.exports = {
  "zustand-no-top-level-getstate-in-hook": {
    meta: {
      type: "suggestion",
      docs: {
        description:
          "disallow a zustand `.getState()` read directly in a hook's own body - use the reactive `useStore()` call there instead, `.getState()` only inside a nested callback/effect",
      },
      schema: [],
      messages: {
        getStateAtHookTopLevel:
          '"{{storeName}}.getState()" is called directly in "{{hookName}}"\'s own body - that loses reactivity, so this hook won\'t re-render when the store changes. Call "{{storeName}}()" there instead (keep ".getState()" only inside a callback/effect for a one-off read).',
      },
    },
    create(context) {
      const storeHookLocalNames = getStoreHooks(context)
      if (storeHookLocalNames.size === 0) return {}

      return {
        CallExpression(node) {
          if (!isGetStateCall(node, storeHookLocalNames)) return

          const enclosingFn = nearestEnclosingFunction(node)
          if (!enclosingFn) return

          const hookName = getFunctionName(enclosingFn)
          if (!hookName || !REACT_HOOK_NAME.test(hookName)) return

          context.report({
            node,
            messageId: "getStateAtHookTopLevel",
            data: { storeName: node.callee.object.name, hookName },
          })
        },
      }
    },
  },
}
