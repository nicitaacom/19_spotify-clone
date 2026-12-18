"use strict"

const { isFunction } = require("../utils/componentFunctions")
const { getStoreHooks } = require("../utils/zustandFiles")

// A store setter handed a fixed value (null, false, true, 0, "") with no check of what the store holds - when the
// store holds that value already, zustand still makes a new state object and every component that reads the store
// renders for nothing (the caller does not call a setter for a same value).
//
// 👎 Bad (10.11.2026 - an AI reply Accept: loadingToast.stop() set abortController null with no start() before it,
//    justSendEmail set uploadProgress null twice on a send with no attachment - 3 useLoading sets, changedFields []):
//   const { setAbortController } = useLoading.getState()
//   setAbortController(null)
// 👍 Good: the field + its setter from the same read, the set only when the value differs
//   const { abortController, setAbortController } = useLoading.getState()
//   if (abortController !== null) setAbortController(null)
// 👎 Bad the same way (10.11.2026 - an "update this one" press set isMusicRecommendationShown true while it was true
//    already, changedFields []): `toast.setX(true)` from `const toast = useToast.getState()`, `useStore.getState().setX(null)`
//
// Quiet when:
// - an if / ternary / && around the set reads the field (`abortController`, `state.abortController`), or an
//   `if (...field...) return` sits right above it in the same block
// - a function around the set (or a callback inside it) sets the field to another fixed value too -
//   `setIsLoading(true)` ... `finally setIsLoading(false)`, `setStatus("success")` ... `setTimeout(() => setStatus("idle"))`,
//   an effect's `setX(true)` + its cleanup `setX(false)` - the 2nd set always changes what the 1st one put there
// - the setter comes from a useState - React skips a same-value useState set on its own

const SETTER_NAME = /^set([A-Z]\w*)$/

function isStoreRead(node, storeHookNames) {
  if (!node || node.type !== "CallExpression") return false
  const callee = node.callee
  if (callee.type === "Identifier") return storeHookNames.has(callee.name)
  return (
    callee.type === "MemberExpression" &&
    callee.property.name === "getState" &&
    callee.object.type === "Identifier" &&
    storeHookNames.has(callee.object.name)
  )
}

// `const { setX } = useStore()` / `useStore.getState()` - true when the setter came from a store read
function isStoreSetter(variable, storeHookNames) {
  const definition = variable && variable.defs[0]
  if (!definition || definition.type !== "Variable") return false
  const declarator = definition.node
  return declarator.id.type === "ObjectPattern" && isStoreRead(declarator.init, storeHookNames)
}

// `const toast = useToast.getState()` - true when the whole store sits in 1 variable (`toast.setX(...)`)
function isStoreVariable(variable, storeHookNames) {
  const definition = variable && variable.defs[0]
  if (!definition || definition.type !== "Variable") return false
  const declarator = definition.node
  return declarator.id.type === "Identifier" && isStoreRead(declarator.init, storeHookNames)
}

// null / undefined / true / false / 0 / "" - the values a reset or a flag puts back
function fixedValueOf(node) {
  if (!node) return undefined
  if (node.type === "Literal") return { value: node.value }
  if (node.type === "Identifier" && node.name === "undefined") return { value: undefined }
  return undefined
}

// true when `node` reads `fieldName` - `fieldName`, `x.fieldName`, `x?.fieldName`. Letter case is ignored: setCSVFileName
// sets csvFileName
function readsField(node, fieldName) {
  const lowerFieldName = fieldName.toLowerCase()
  let isFound = false
  function walk(current) {
    if (isFound || !current || typeof current.type !== "string" || isFunction(current)) return
    if (current.type === "Identifier" && current.name.toLowerCase() === lowerFieldName) isFound = true
    const isFieldMember =
      current.type === "MemberExpression" && !current.computed && current.property.name.toLowerCase() === lowerFieldName
    if (isFieldMember) isFound = true
    for (const key of Object.keys(current)) {
      if (key === "parent") continue
      const child = current[key]
      if (Array.isArray(child)) child.forEach(walk)
      else if (child && typeof child.type === "string") walk(child)
    }
  }
  walk(node)
  return isFound
}

function isEarlyReturnIf(statement) {
  if (!statement || statement.type !== "IfStatement") return false
  const consequent = statement.consequent
  if (consequent.type === "ReturnStatement") return true
  return consequent.type === "BlockStatement" && consequent.body.some(inner => inner.type === "ReturnStatement")
}

// an if / ternary / && around the call reads the field, or an `if (...field...) return` sits above it in its block
function isCheckedBeforeSet(callNode, fieldName) {
  let child = callNode
  for (let current = callNode.parent; current && !isFunction(current); current = current.parent) {
    if (current.type === "IfStatement" && current.test !== child && readsField(current.test, fieldName)) return true
    if (current.type === "ConditionalExpression" && current.test !== child && readsField(current.test, fieldName)) return true
    if (current.type === "LogicalExpression" && current.right === child && readsField(current.left, fieldName)) return true
    if (current.type === "BlockStatement" || current.type === "Program") {
      const statementIndex = current.body.indexOf(child)
      const statementsAbove = current.body.slice(0, Math.max(0, statementIndex))
      if (statementsAbove.some(statement => isEarlyReturnIf(statement) && readsField(statement.test, fieldName))) return true
    }
    child = current
  }
  return false
}

// every function around the node, nearest first - an abort listener / setTimeout / effect cleanup inside a handler
function enclosingFunctions(node) {
  const functions = []
  for (let current = node.parent; current; current = current.parent) if (isFunction(current)) functions.push(current)
  return functions
}

// true when a function around `fixedSet` (or one of its own nested callbacks) sets the field to another value -
// setIsLoading(true) ... finally setIsLoading(false), setPreviewingId(id) ... finally setPreviewingId(null),
// setStatus("success") ... setTimeout(() => setStatus("idle"))
function hasOtherValueAround(fixedSet, allSets, sourceCode) {
  const ownFunctions = enclosingFunctions(fixedSet.callNode)
  const ownValueText = sourceCode.getText(fixedSet.callNode.arguments[0])
  return allSets.some(otherCall => {
    if (otherCall === fixedSet.callNode || sourceCode.getText(otherCall.arguments[0]) === ownValueText) return false
    const otherFunctions = enclosingFunctions(otherCall)
    return ownFunctions.some(ownFunction => otherFunctions.includes(ownFunction))
  })
}

module.exports = {
  "zustand-set-literal-needs-check": {
    meta: {
      type: "problem",
      docs: {
        description: "flag a store setter handed null / false / true / 0 / '' with no check of the value the store holds",
      },
      schema: [],
      messages: {
        setLiteralNeedsCheck:
          '"{{calleeText}}({{valueText}})" sets {{fieldName}} without reading it - when {{fieldName}} is {{valueText}} already, every reader of the store renders for nothing. Read {{fieldName}} with {{setterName}} from the same getState() and write `if ({{fieldName}} !== {{valueText}}) {{setterName}}({{valueText}})`.',
      },
    },
    create(context) {
      const sourceCode = context.sourceCode
      const storeHookNames = getStoreHooks(context)
      if (storeHookNames.size === 0) return {}

      function variableOf(identifier) {
        for (let scope = sourceCode.getScope(identifier); scope; scope = scope.upper) {
          const variable = scope.set.get(identifier.name)
          if (variable) return variable
        }
        return null
      }

      // setter name -> every call of a store setter by that name (any value) + its fixed-value calls, read at
      // Program:exit. By name, not by variable - a handler and its finally often read the setter twice
      const setsBySetterName = new Map()

      // the setter's own name when the callee is a store setter - `setX(...)` from a destructured store read,
      // `toast.setX(...)` from a store variable, `useToast.getState().setX(...)` straight off the store
      function storeSetterNameOf(callee) {
        if (callee.type === "Identifier") return isStoreSetter(variableOf(callee), storeHookNames) ? callee.name : null
        if (callee.type !== "MemberExpression" || callee.computed || callee.property.type !== "Identifier") return null
        const isOnStore =
          (callee.object.type === "Identifier" && isStoreVariable(variableOf(callee.object), storeHookNames)) ||
          isStoreRead(callee.object, storeHookNames)
        return isOnStore ? callee.property.name : null
      }

      return {
        CallExpression(callNode) {
          if (callNode.arguments.length !== 1) return
          const storeSetterName = storeSetterNameOf(callNode.callee)
          const setterMatch = storeSetterName && SETTER_NAME.exec(storeSetterName)
          if (!setterMatch) return
          // the callee's own text - `toast.setX` and a destructured `setX` in the same file stay 2 groups
          const setterText = sourceCode.getText(callNode.callee)
          if (!setsBySetterName.has(setterText)) setsBySetterName.set(setterText, { allSets: [], fixedSets: [] })
          const sets = setsBySetterName.get(setterText)
          sets.allSets.push(callNode)
          const fixedValue = fixedValueOf(callNode.arguments[0])
          if (!fixedValue) return
          const fieldName = setterMatch[1].charAt(0).toLowerCase() + setterMatch[1].slice(1)
          sets.fixedSets.push({ callNode, fieldName, fixedValue, setterName: storeSetterName })
        },

        "Program:exit"() {
          for (const { allSets, fixedSets } of setsBySetterName.values()) {
            for (const fixedSet of fixedSets) {
              const { callNode, fieldName } = fixedSet
              if (hasOtherValueAround(fixedSet, allSets, sourceCode)) continue
              if (isCheckedBeforeSet(callNode, fieldName)) continue
              context.report({
                node: callNode,
                messageId: "setLiteralNeedsCheck",
                data: {
                  calleeText: sourceCode.getText(callNode.callee),
                  setterName: fixedSet.setterName,
                  fieldName,
                  valueText: sourceCode.getText(callNode.arguments[0]),
                },
              })
            }
          }
        },
      }
    },
  },
}
