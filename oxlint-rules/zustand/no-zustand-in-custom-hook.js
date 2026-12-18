"use strict"

const { calleeName, getCustomHook, nearestEnclosingFunction } = require("../utils/componentFunctions")
const { isImportedStore } = require("../utils/zustandFiles")
const { definition, getZustandStores, importedName, returnedValue } = require("../utils/zustandStores")

function invokesFactory(identifier) {
  const call = identifier.parent
  if (call.type !== "CallExpression") return false
  if (call.callee === identifier) return true

  // React invokes a lazy initializer even when it is passed without parentheses.
  const name = calleeName(call)
  if (name === "useReducer") return call.arguments[2] === identifier
  return (name === "useState" || name === "useMemo") && call.arguments[0] === identifier
}

function creatingHook(node, context, seen = new Set()) {
  for (let fn = nearestEnclosingFunction(node); fn; fn = nearestEnclosingFunction(fn)) {
    if (seen.has(fn)) return
    seen.add(fn)

    if (getCustomHook(fn, context.filename)) return fn

    // Follow calls to local helpers such as useState(() => createMySongsStore(songs)).
    const declaration = fn.type === "FunctionDeclaration" ? fn : fn.parent
    if (declaration.type !== "FunctionDeclaration" && declaration.type !== "VariableDeclarator") continue
    const binding = context.sourceCode.getDeclaredVariables(declaration).find(v => v.name === declaration.id?.name)
    for (const { identifier } of binding?.references ?? []) {
      if (!invokesFactory(identifier)) continue
      const hook = creatingHook(identifier, context, seen)
      if (hook) return hook
    }
  }
}

// Check what leaves the hook. An imported factory may have no createStore call in this file.
function onlyReturnsStore(fn, context) {
  const { sourceCode } = context
  if (fn.body.type === "BlockStatement") {
    const statements = fn.body.body
    if (statements.at(-1)?.type !== "ReturnStatement") return false
    if (statements.slice(0, -1).some(s => s.type !== "VariableDeclaration" || s.kind !== "const")) return false
  }

  let value = returnedValue(fn)
  const seen = new Set()
  while (value?.type === "Identifier" && !seen.has(value)) {
    seen.add(value)
    const declaration = definition(value, sourceCode)?.node
    if (declaration?.type !== "VariableDeclarator" || declaration.id.type !== "Identifier") break
    if (declaration.parent.parent !== fn.body) break
    value = declaration.init
  }

  if (value?.type === "CallExpression") {
    if (importedName(value.callee, sourceCode) === "useStore") return value.arguments.length === 1
    if (value.arguments.length) return false
    value = value.callee
    if (value.type === "MemberExpression" && value.property.name === "getState") value = value.object
  }
  if (value?.type !== "Identifier") return false
  const binding = definition(value, sourceCode)
  if (binding?.type === "ImportBinding") return isImportedStore(context, binding)
  return getZustandStores(sourceCode).some(store => store.id && store.id === binding?.node.id)
}

module.exports = {
  "no-zustand-in-custom-hook": {
    meta: {
      type: "suggestion",
      docs: { description: "Keep store creation out of custom hooks and avoid hooks that only return a Zustand store." },
      schema: [],
      messages: {
        storeInHook: '"{{hook}}" creates a Zustand store. Create it outside the hook and read it where needed.',
        storeWrapper: '"{{hook}}" only returns the whole Zustand store. Remove the wrapper and use the store directly at the call site.',
      },
    },
    create(context) {
      const wrappers = new Set()
      function checkHook(fn) {
        const hook = getCustomHook(fn, context.filename)
        if (!hook || !onlyReturnsStore(fn, context)) return
        wrappers.add(fn)
        context.report({ node: hook.node, messageId: "storeWrapper", data: { hook: hook.name } })
      }

      return {
        FunctionDeclaration: checkHook,
        FunctionExpression: checkHook,
        ArrowFunctionExpression: checkHook,
        "Program:exit"() {
          for (const store of getZustandStores(context.sourceCode)) {
            const fn = creatingHook(store.call, context)
            if (!fn || wrappers.has(fn)) continue
            const { name } = getCustomHook(fn, context.filename)
            context.report({ node: store.factoryNode, messageId: "storeInHook", data: { hook: name } })
          }
        },
      }
    },
  },
}
