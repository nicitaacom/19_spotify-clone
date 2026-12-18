"use strict"

const {
  calleeName, depsHookOf, nearestEnclosingFunction, outermostNestedFunction, ownerNameOf,
} = require("../utils/componentFunctions")
const { getStoreHooks } = require("../utils/zustandFiles")

// A store read at render - `const { setIsFocus } = useLoading()` - subscribes the component to EVERY
// write to that store: a toast, a focus somewhere else, a bulk progress line. When the component uses
// what it read ONLY inside a click handler or an effect, each of those writes re-renders it for
// nothing - the handler can read the same value on the spot. So read it there:
// `useStore.getState()` inside the handler. The mirror of zustand-no-top-level-getstate-in-hook,
// which flags the opposite (a getState() read where the value IS needed at render).
//
// 👎 Bad (OpenedEmail re-rendered twice per toast - show + close - only to call toast.show on a hotkey):
//   const toast = useToast()
//   useHotkey({ onKeyPressFn: () => toast.show("info", "...") })
// 👍 Good:
//   useHotkey({ onKeyPressFn: () => { const toast = useToast.getState(); toast.show("info", "...") } })
//
// A second shape, same cause - the WHOLE store object in a deps array. It is a new object after every
// write to that store, so the effect re-runs (or the callback is rebuilt, and every memo()'d row that
// gets it re-renders) on every write. useSetOutreached had `[toast, ...]` - a failed select showed an
// error toast, the toast fired the effect again, the effect sent the select again: 100 requests in 93ms.
// 👎 Bad:  useCallback(async () => { ...toast.show(...) }, [encryptedEnvsClient, toast])
// 👍 Good: useCallback(async () => { const toast = useToast.getState(); ... }, [encryptedEnvsClient])
// Quiet when the code reads a FIELD off that store object (`store.activeDropdown`, `const { day } = store`)
// - there the deps entry is what makes the effect see the change (useKeyboardHoursNavigation attaches
// its keydown listener only once a dropdown opens), so getState() would break it. Only a store used
// for its methods alone (`toast.show(...)`, or passed along as an argument) gets the deps warning.
//
// Never flagged: a read the component also uses at render - JSX, a prop, a computed value, a
// destructured value in a deps array. That use is exactly why the component should re-render.
// A destructured read (`const { setX } = useStore()`) is flagged in a COMPONENT only - inside a
// hook, the component that calls the hook often reads the same store for its own render anyway, so
// moving that one read changes nothing (this rule sees one file, never the caller). A whole-store
// read (`const toast = useToast()`) is flagged in hooks too - nothing reads a whole store object
// at render except to show it.
// Only 4 places count as "handler only" on purpose - anything else is treated as a render use, since a
// missed warning costs less than a wrong one:
//   1. the first argument of useEffect / useLayoutEffect / useInsertionEffect / useCallback
//   2. a JSX event prop - onClick={() => ...}
//   3. an object key that names an event - { onKeyPressFn: () => ... } / { handleX: () => ... }
//   4. a function named handleX / onX that nothing calls during render

const REACT_HOOK_NAME = /^use[A-Z]/
const COMPONENT_NAME = /^[A-Z]/
const EVENT_NAME = /^(on|handle)[A-Z]/
const EFFECT_HOOKS = new Set(["useEffect", "useLayoutEffect", "useInsertionEffect"])

function declaredNameOf(fn) {
  if (fn.type === "FunctionDeclaration") return fn.id ? fn.id.name : null
  const parent = fn.parent
  return parent && parent.type === "VariableDeclarator" && parent.id.type === "Identifier" ? parent.id.name : null
}

// true only for the 4 places listed in the header - everything else runs (or may run) during render
function runsOnlyOnEvent(fn, ownerFn, sourceCode) {
  const parent = fn.parent
  if (parent.type === "CallExpression" && parent.arguments[0] === fn) {
    const name = calleeName(parent)
    return EFFECT_HOOKS.has(name) || name === "useCallback"
  }
  if (parent.type === "JSXExpressionContainer" && parent.parent && parent.parent.type === "JSXAttribute") {
    return parent.parent.name.type === "JSXIdentifier" && /^on[A-Z]/.test(parent.parent.name.name)
  }
  if (parent.type === "Property" && parent.value === fn) {
    return parent.key.type === "Identifier" && EVENT_NAME.test(parent.key.name)
  }
  const name = declaredNameOf(fn)
  if (!name || !EVENT_NAME.test(name)) return false
  const declarationNode = fn.type === "FunctionDeclaration" ? fn : fn.parent
  for (const variable of sourceCode.getDeclaredVariables(declarationNode)) {
    for (const reference of variable.references) {
      const id = reference.identifier
      const isCall = id.parent.type === "CallExpression" && id.parent.callee === id
      if (isCall && outermostNestedFunction(id, ownerFn) === null) return false
    }
  }
  return true
}

// `toast.show(...)` or `helperFn(toast)` - the store object used for its methods only, never a field read
function isMethodOnlyUse(identifier) {
  const parent = identifier.parent
  if (parent.type === "MemberExpression" && parent.object === identifier) {
    const call = parent.parent
    return call.type === "CallExpression" && call.callee === parent
  }
  return parent.type === "CallExpression" && parent.arguments.includes(identifier)
}

// a 2nd `useStore()` read in the same component keeps the subscription alive anyway
function readsStoreElsewhere(ownerFn, declarator, storeName) {
  const statements = ownerFn.body && ownerFn.body.type === "BlockStatement" ? ownerFn.body.body : []
  return statements.some(
    statement =>
      statement.type === "VariableDeclaration" &&
      statement.declarations.some(
        other =>
          other !== declarator &&
          other.init &&
          other.init.type === "CallExpression" &&
          other.init.callee.type === "Identifier" &&
          other.init.callee.name === storeName,
      ),
  )
}

module.exports = {
  "zustand-read-in-handler": {
    meta: {
      type: "suggestion",
      docs: {
        description:
          "flag a zustand store read at render that only handlers/effects use, and a whole store object in a deps array - both re-render on every write to that store",
      },
      schema: [],
      messages: {
        handlerOnlyRead:
          '"{{storeName}}()" re-renders "{{ownerName}}" on every {{storeName}} write, but {{names}} is only used inside a handler or effect - those can read it on the spot. Use "{{storeName}}.getState()" inside that handler instead.',
        storeInDeps:
          '"{{name}}" is the whole {{storeName}} store - a new object after every {{storeName}} write, so this {{hookName}} {{consequence}} on every write. Read "{{storeName}}.getState()" inside it and take "{{name}}" out of the deps.',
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
          const ownerFn = nearestEnclosingFunction(declarator)
          if (!ownerFn) return
          const ownerName = ownerNameOf(ownerFn)
          if (!ownerName || !(REACT_HOOK_NAME.test(ownerName) || COMPONENT_NAME.test(ownerName))) return
          if (declarator.id.type !== "Identifier" && declarator.id.type !== "ObjectPattern") return
          if (declarator.id.type === "ObjectPattern" && declarator.id.properties.some(p => p.type === "RestElement")) return

          const storeName = init.callee.name
          const isWholeStore = declarator.id.type === "Identifier"
          const isComponent = COMPONENT_NAME.test(ownerName)
          const usedNames = []
          let hasRenderUse = false

          for (const variable of sourceCode.getDeclaredVariables(declarator)) {
            const reads = variable.references.filter(reference => reference.identifier !== variable.identifiers[0])
            if (reads.length === 0) continue
            usedNames.push(variable.name)
            // a field read off the whole store makes its deps entry the reason the effect sees a change
            const readsStoreFields = reads.some(reference => !depsHookOf(reference.identifier) && !isMethodOnlyUse(reference.identifier))
            for (const reference of reads) {
              const id = reference.identifier
              const depsHook = depsHookOf(id)
              if (depsHook) {
                if (!isWholeStore || readsStoreFields) hasRenderUse = true
                else if (depsHook !== "useMemo") {
                  context.report({
                    node: id,
                    messageId: "storeInDeps",
                    data: {
                      name: variable.name,
                      storeName,
                      hookName: depsHook,
                      consequence: depsHook === "useCallback" ? "is rebuilt (and every memo()'d child that gets it re-renders)" : "re-runs",
                    },
                  })
                }
                continue
              }
              const nestedFn = outermostNestedFunction(id, ownerFn)
              if (!nestedFn || !runsOnlyOnEvent(nestedFn, ownerFn, sourceCode)) hasRenderUse = true
            }
          }

          if (hasRenderUse || usedNames.length === 0) return
          if (!isWholeStore && (!isComponent || readsStoreElsewhere(ownerFn, declarator, storeName))) return
          context.report({
            node: declarator,
            messageId: "handlerOnlyRead",
            data: { storeName, ownerName, names: usedNames.map(name => `"${name}"`).join(", ") },
          })
        },
      }
    },
  },
}
