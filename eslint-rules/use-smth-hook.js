"use strict"

const { getComponentName, getFunctionName, isFunction, walk } = require("./utils/componentFunctions")

function getCallName(node) {
  if (node?.type !== "CallExpression") return
  const { callee } = node
  if (callee.type === "Identifier") return callee.name
  if (callee.type === "MemberExpression" && !callee.computed) return callee.property.name
}

function getEffect(statement) {
  if (statement.type !== "ExpressionStatement") return
  const call = statement.expression
  if (!/^use(Layout)?Effect$/.test(getCallName(call) ?? "")) return
  if (isFunction(call.arguments[0])) return call
}

function inspectEffect(effect, visitorKeys) {
  const result = { fetchName: undefined, setsState: false, logs: false }
  walk(effect.arguments[0].body, visitorKeys, node => {
    if (node.type === "AwaitExpression") {
      const name = getCallName(node.argument)
      if (name === "fetch" || /^(selectDB|insertDB|updateDB|deleteDB|getRedis|setRedis|updRedis|delRedis)|Action$/.test(name ?? "")) {
        result.fetchName ??= name
      }
    }

    const name = getCallName(node)
    if (/^set[A-Z]/.test(name ?? "")) result.setsState = true
    if (name === "log" && node.callee.object?.name === "console") result.logs = true
  })
  return result
}

function returnsSkeleton(fn, visitorKeys) {
  let found = false
  walk(fn.body, visitorKeys, node => {
    if (found || isFunction(node)) return false
    const returned = node.type === "ReturnStatement" ? node.argument : node === fn.body ? node : null
    if (returned?.type === "ObjectExpression") {
      found = returned.properties.some(property => property.type === "Property" &&
        !property.computed && (property.key.name ?? property.key.value) === "isSkeleton")
    }
  })
  return found
}

module.exports = {
  "use-smth-hook": {
    meta: {
      type: "suggestion",
      docs: { description: "Move component effects and asynchronous handlers into named hooks" },
      schema: [],
      messages: {
        preferSetHookFetch: "This effect awaits {{fetchName}} and sets state. Move it into a useSet… hook that returns loading and error state.",
        preferSetHookValidation: "This effect logs with console.log. Move validation into a useSet… hook and return the error for the component to display.",
        setHookWrongName: "{{hook}} sets state in an effect and returns isSkeleton. Name it {{suggestion}}.",
        preferHandlersHook: "Create {{hook}} and move {{handler}} into it.",
      },
    },
    create(context) {
      const { visitorKeys } = context.sourceCode

      function check(node) {
        if (node.body.type !== "BlockStatement") return

        const name = getFunctionName(node)
        const shouldCheckSetHook = /^use[A-Z0-9]/.test(name ?? "") && !/^useSet[A-Z0-9]/.test(name)
        const component = shouldCheckSetHook ? undefined : getComponentName(node, context)
        if (!component && !shouldCheckSetHook) return

        for (const statement of node.body.body) {
          const effect = getEffect(statement)
          if (effect) {
            const { fetchName, setsState, logs } = inspectEffect(effect, visitorKeys)
            if (component && fetchName && setsState) {
              context.report({ node: effect, messageId: "preferSetHookFetch", data: { fetchName } })
            } else if (component && logs) {
              context.report({ node: effect, messageId: "preferSetHookValidation" })
            } else if (shouldCheckSetHook && setsState && returnsSkeleton(node, visitorKeys)) {
              context.report({
                node,
                messageId: "setHookWrongName",
                data: { hook: name, suggestion: `useSet${name.slice(3)}` },
              })
              return
            }
          }

          if (!component) continue
          const hook = `use${component}Handlers`
          if (statement.type === "FunctionDeclaration" && statement.async && statement.id) {
            context.report({ node: statement.id, messageId: "preferHandlersHook", data: { hook, handler: statement.id.name } })
          }
          if (statement.type !== "VariableDeclaration") continue
          for (const { id, init } of statement.declarations) {
            if (id.type !== "Identifier") continue
            const fn = getCallName(init) === "useCallback" ? init.arguments[0] : init
            if (isFunction(fn) && fn.async) {
              context.report({ node: id, messageId: "preferHandlersHook", data: { hook, handler: id.name } })
            }
          }
        }
      }

      return { FunctionDeclaration: check, FunctionExpression: check, ArrowFunctionExpression: check }
    },
  },
}
