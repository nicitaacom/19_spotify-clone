"use strict"

const {
  calleeName, depsHookOf, nearestEnclosingFunction, outermostNestedFunction, ownerNameOf,
} = require("../utils/componentFunctions")
const { getStoreHooks } = require("../utils/zustandFiles")

// A value read from a zustand store at render and used ONLY inside a useCallback sits in that callback's deps for one
// reason: so the callback sees the newest value. The cost: every change to that value makes a new function, and every
// memo()'d child that gets the function renders again - with nothing new on screen. getState() inside the callback
// gives the newest value with the same function every render.
//
// 👎 Bad (10.11.2026 - 1 keystroke in a Schedule rule input rendered 5 ProfileButtons: setSettings made `settings` a
//    new array, handleSelectProfile a new function, every memo()'d ProfileButton got a new prop):
//   const { settings } = useAIReplyDecisions()
//   const handleSelectProfile = useCallback((id: string) => {
//     const setting = settings.find(row => row.id === id)
//   }, [settings])
// 👍 Good:
//   const handleSelectProfile = useCallback((id: string) => {
//     const { settings } = useAIReplyDecisions.getState()
//     const setting = settings.find(row => row.id === id)
//   }, [])
//
// Quiet when:
// - the value is used anywhere else - JSX, a prop, a computed value, an effect: that use is why the owner renders
// - the value is called (`setActiveSetting(...)`) - a store method, zustand keeps it the same function
// - the store is useEnvs or useAccountsStore - encryptedEnvsClient / selectedEA / userId change on login or an EA
//   switch only, never on an edit, and a callback rebuilt on an EA switch is the callback the new EA needs
//
// The other half of the same cost lives in zustand-read-in-handler: a store read that ONLY a handler uses.

const REACT_HOOK_NAME = /^use[A-Z]/
const COMPONENT_NAME = /^[A-Z]/
const SESSION_STORES = new Set(["useEnvs", "useAccountsStore"])

function isUseCallbackDeps(identifier) {
  return depsHookOf(identifier) === "useCallback"
}

function isUseCallbackBody(fn) {
  const parent = fn && fn.parent
  return !!parent && parent.type === "CallExpression" && calleeName(parent) === "useCallback" && parent.arguments[0] === fn
}

function isCalledDirectly(identifier) {
  return identifier.parent.type === "CallExpression" && identifier.parent.callee === identifier
}

module.exports = {
  "zustand-no-value-in-callback-deps": {
    meta: {
      type: "suggestion",
      docs: {
        description:
          "flag a zustand store value used only inside useCallback - in its deps every change makes a new function and re-renders memo()'d children",
      },
      schema: [],
      messages: {
        callbackDepsOnly:
          '"{{name}}" from "{{storeName}}()" is used only inside useCallback - in its deps every change to it makes a new function, and every memo()\'d child that gets it renders again. Read it with "{{storeName}}.getState()" inside the callback and take "{{name}}" out of the deps.',
      },
    },
    create(context) {
      const sourceCode = context.sourceCode
      const storeHookNames = getStoreHooks(context)
      if (storeHookNames.size === 0) return {}

      return {
        VariableDeclarator(declarator) {
          const init = declarator.init
          if (!init || init.type !== "CallExpression" || init.arguments.length > 0) return
          if (init.callee.type !== "Identifier" || !storeHookNames.has(init.callee.name)) return
          if (SESSION_STORES.has(init.callee.name) || declarator.id.type !== "ObjectPattern") return
          const ownerFn = nearestEnclosingFunction(declarator)
          const ownerName = ownerFn && ownerNameOf(ownerFn)
          if (!ownerName || !(REACT_HOOK_NAME.test(ownerName) || COMPONENT_NAME.test(ownerName))) return

          for (const variable of sourceCode.getDeclaredVariables(declarator)) {
            const reads = variable.references.filter(reference => reference.identifier !== variable.identifiers[0])
            const depsReads = reads.filter(reference => isUseCallbackDeps(reference.identifier))
            if (depsReads.length === 0) continue
            const isCallbackOnly = reads.every(
              reference =>
                isUseCallbackDeps(reference.identifier) ||
                (!isCalledDirectly(reference.identifier) &&
                  isUseCallbackBody(outermostNestedFunction(reference.identifier, ownerFn))),
            )
            if (!isCallbackOnly) continue
            for (const reference of depsReads) {
              context.report({
                node: reference.identifier,
                messageId: "callbackDepsOnly",
                data: { name: variable.name, storeName: init.callee.name },
              })
            }
          }
        },
      }
    },
  },
}
