"use strict"

const { parse } = require("node:path")
const { calleeName, getFunctionName, isFunction, nearestEnclosingFunction, walk } = require("./utils/componentFunctions")
const { getMainExportLineLoc } = require("./utils/mainExportLoc")
const { getZustandStores, isPersistCall } = require("./utils/zustandStores")

// Resolve the binding in the returning hook's scope. Another hook may use the same local name.
function returnedValue(value, sourceCode) {
  if (value.type === "Identifier") {
    let scope = sourceCode.getScope(value)
    while (scope && !scope.set.has(value.name)) scope = scope.upper
    const definition = scope?.set.get(value.name)?.defs[0]
    if (definition?.type === "FunctionName") return definition.node
    if (definition?.node.id?.type !== "Identifier") return
    value = definition.node.init
  }
  return calleeName(value) === "useCallback" ? value.arguments[0] : value
}

function getHookReturnProperties(sourceCode) {
  const properties = []
  walk(sourceCode.ast, sourceCode.visitorKeys, node => {
    if (node.type !== "ReturnStatement" && node.type !== "ArrowFunctionExpression") return
    const owner = node.type === "ReturnStatement" ? nearestEnclosingFunction(node) : node
    if (!owner || !/^use[A-Z]/.test(getFunctionName(owner) ?? "")) return

    let object = node.type === "ReturnStatement" ? node.argument : node.body
    while (object?.type === "TSAsExpression" || object?.type === "TSSatisfiesExpression") object = object.expression
    if (object?.type !== "ObjectExpression") return
    for (const prop of object.properties) {
      if (prop.type !== "Property" || prop.computed) continue
      const name = prop.key.name ?? prop.key.value
      if (typeof name === "string") properties.push({ name, value: returnedValue(prop.value, sourceCode) })
    }
  })
  return properties
}

// A handler that only forwards one bare function call adds no behavior.
function getTrivialPassthroughCallee(fnNode) {
  const body = fnNode.body
  let expression = null
  if (body && body.type === "BlockStatement") {
    if (body.body.length !== 1) return null
    const statement = body.body[0]
    if (statement.type !== "ExpressionStatement") return null
    expression = statement.expression
  } else if (body && body.type === "CallExpression") {
    expression = body
  } else {
    return null
  }

  if (expression.type !== "CallExpression" || expression.callee.type !== "Identifier") return null
  return expression.callee.name
}

const NATIVE_TIMER_SETTERS = new Set(["setInterval", "setTimeout", "setImmediate"])

// Updates often run in an effect callback, so include nested functions.
function containsUpdate(sourceCode) {
  let found = false
  walk(sourceCode.ast, sourceCode.visitorKeys, node => {
    if (found) return false
    const name = calleeName(node)
    found = node.type === "AwaitExpression" ||
      (/^set[A-Z]/.test(name) && !NATIVE_TIMER_SETTERS.has(name)) ||
      /^update[A-Z]\w*Fn$/.test(name)
  })
  return found
}

module.exports = {
  "hook-naming-convention": {
    meta: {
      type: "suggestion",
      docs: { description: "Match hook filenames to store persistence, returned values and side effects." },
      schema: [],
      messages: {
        storeMissingPersist: 'This Zustand store has no persist() middleware. Remove the "Store" suffix from "{{filename}}".',
        nonStoreHasPersist: 'This Zustand store uses persist(). Name the file "{{suggestion}}" and match the exported hook to it.',
        handlersReturnsNonFunction:
          '"{{name}}" returns "{{prop}}". A handlers hook can return functions, isLocalLoading and localError.',
        handlersReturnsNonHandleName:
          'Give the returned function "{{prop}}" in "{{name}}" a handleXxx name, such as handleDelete.',
        handlersFileHasNoHandlers:
          '"{{name}}" should return at least one handleXxx function.',
        autoUpdateReturnsHandlers:
          'Move the returned handler "{{prop}}" out of the automatic update hook "{{name}}".',
        trivialPassthroughHandler:
          '"{{name}}" only calls "{{callee}}()". Use {{callee}} directly if the handler adds no behavior.',
        setFileWrongReturn:
          '"{{name}}" returns "{{prop}}". A useSet hook can return skeleton flags, loading-on-top flags, refetch functions and errors.',
        autoUpdateNoOp:
          '"{{name}}" has no state update or await. Rename the hook to describe what it does.',
        pusherHookWrongName:
          '"{{name}}" declares "const pusherClient = getPusherClient()". Rename the hook file to useSubscribeXxx.',
      },
    },
    create(context) {
      const { name: basename, base: filename } = parse(context.filename)
      const { sourceCode } = context

      const isStoreFile = /Store$/.test(basename) && /^use/.test(basename)
      const isHandlersFile = /Handlers$/.test(basename) && /^use/.test(basename)
      const isAutoUpdateFile = /^useAutoUpdate/.test(basename)
      const isSetFile = /^useSet[A-Z]/.test(basename)
      const isSubscribeFile = /^useSubscribe[A-Z]/.test(basename)
      return {
        VariableDeclarator(node) {
          if (isSubscribeFile || node.parent.kind !== "const" || node.id.name !== "pusherClient") return
          if (node.init?.type !== "CallExpression" || node.init.callee.name !== "getPusherClient") return
          context.report({ node: node.id, messageId: "pusherHookWrongName", data: { name: basename } })
        },
        Program(node) {
          const stores = getZustandStores(sourceCode)
          const persisted = stores.find(({ persist }) =>
            persist && (isPersistCall(persist, sourceCode) || persist.callee.name === "persistIfOneDeviceFn"),
          )
          if (stores.length && isStoreFile !== Boolean(persisted)) {
            const store = persisted ?? stores[0]
            const hook = /^use[A-Z]/.test(basename) ? basename : "useSomething"
            context.report({
              node: store.id ?? store.call.callee,
              messageId: persisted ? "nonStoreHasPersist" : "storeMissingPersist",
              data: { filename, suggestion: hook + "Store.ts" },
            })
          }

          if (!isHandlersFile && !isAutoUpdateFile && !isSetFile) return
          const mainExportLoc = getMainExportLineLoc(node, sourceCode, basename)

          const returnProperties = getHookReturnProperties(sourceCode)
          if (isHandlersFile) {
            let hasHandler = false
            const checked = new Set()
            for (const { name, value } of returnProperties) {
              if (name === "isLocalLoading" || name === "localError") continue
              const data = { name: basename, prop: name }
              if (value && !isFunction(value)) {
                context.report({ loc: mainExportLoc, messageId: "handlersReturnsNonFunction", data })
                continue
              }
              if (!/^handle[A-Z]/.test(name)) {
                context.report({ loc: mainExportLoc, messageId: "handlersReturnsNonHandleName", data })
                continue
              }
              hasHandler = true
              if (!value || checked.has(value)) continue
              checked.add(value)
              const callee = getTrivialPassthroughCallee(value)
              if (callee) context.report({ node: value, messageId: "trivialPassthroughHandler", data: { name, callee } })
            }
            if (!hasHandler) {
              context.report({ loc: mainExportLoc, messageId: "handlersFileHasNoHandlers", data: { name: basename } })
            }
          }

          if (isAutoUpdateFile) {
            for (const { name, value } of returnProperties) {
              if (isFunction(value)) {
                context.report({ loc: mainExportLoc, messageId: "autoUpdateReturnsHandlers", data: { name: basename, prop: name } })
              }
            }
            if (!containsUpdate(sourceCode)) {
              context.report({ loc: mainExportLoc, messageId: "autoUpdateNoOp", data: { name: basename } })
            }
          }

          if (isSetFile) {
            for (const { name } of returnProperties) {
              const isSkeletonName = /^is[A-Z]\w*Skeleton$/.test(name) || name === "isSkeleton"
              const isAllowedName =
                isSkeletonName || /^is\w*LoadingOnTop$/.test(name) || /^refetch[A-Z]/.test(name) || /error/i.test(name)
              if (!isAllowedName) {
                context.report({ loc: mainExportLoc, messageId: "setFileWrongReturn", data: { name: basename, prop: name } })
              }
            }
          }
        },
      }
    },
  },
}
