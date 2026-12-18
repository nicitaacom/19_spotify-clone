"use strict"

const { isFunction } = require("../utils/componentFunctions")
const { getStoreHooks } = require("../utils/zustandFiles")

// A store setter called with the value that same store already holds sets nothing new - zustand still makes a new
// state object, and every component that reads the store renders again (the caller does
// not call a setter for a same value).
//
// 👎 Bad (10.11.2026 - opening AccountModal mounted ThemeChanger, its effect set the theme useThemeStore already held,
//    EmailsSection reads useThemeStore for isHalloween - EmailsSection and its Emails list rendered for nothing):
//   const { theme, setTheme } = useThemeStore()
//   const setDocumentTheme = (themeName: TTheme) => { document.documentElement.classList.add(themeName); setTheme(themeName) }
//   useEffect(() => { setDocumentTheme(theme) }, [])
// 👍 Good:
//   const { theme, setTheme } = useThemeStore()
//   const setDocumentTheme = (themeName: TTheme) => { document.documentElement.classList.add(themeName) }
//   // same as a useSetSmth hook with no await - theme comes from localStorage, the effect puts its class on <html>
//   useEffect(() => { setDocumentTheme(theme) }, [])
//   <button disabled={theme === color.name} onClick={() => { setDocumentTheme(color.name); setTheme(color.name) }} />
//
// Reports 2 shapes inside a useEffect / useLayoutEffect, both with `x` and `setX` read with useStore() in the same
// component / hook:
//   1. setX(x)
//   2. fn(x) - fn is a function declared in the same component / hook that hands that parameter to setX(...)

function storeNameOfRead(init, storeHookNames) {
  if (!init || init.type !== "CallExpression" || init.arguments.length > 0) return null
  const callee = init.callee
  return callee.type === "Identifier" && storeHookNames.has(callee.name) ? callee.name : null
}

const EFFECT_HOOKS = new Set(["useEffect", "useLayoutEffect"])

// true when the call sits inside a useEffect / useLayoutEffect callback - there the render value is the value the
// store holds, so handing it to its own setter sets nothing new
function isInsideEffect(node) {
  for (let current = node.parent; current; current = current.parent) {
    if (!isFunction(current)) continue
    const parent = current.parent
    if (parent && parent.type === "CallExpression" && parent.arguments[0] === current) {
      const callee = parent.callee
      const name = callee.type === "Identifier" ? callee.name : callee.type === "MemberExpression" ? callee.property.name : null
      if (EFFECT_HOOKS.has(name)) return true
    }
  }
  return false
}

// theme -> setTheme, isFocus -> setIsFocus
function setterNameOf(fieldName) {
  return `set${fieldName.charAt(0).toUpperCase()}${fieldName.slice(1)}`
}

module.exports = {
  "zustand-no-set-own-value": {
    meta: {
      type: "problem",
      docs: {
        description: "flag a store setter called with the value that same store already holds - a set with nothing new",
      },
      schema: [],
      messages: {
        setOwnValue:
          '"{{setterName}}({{fieldName}})" sets the value {{storeName}} already holds - every {{storeName}} reader renders for nothing. Do not call it here.',
        setOwnValueThroughFn:
          '"{{fnName}}({{fieldName}})" hands {{fieldName}} to {{setterName}} - it sets the value {{storeName}} already holds, every {{storeName}} reader renders for nothing. Split the set out of {{fnName}}.',
      },
    },
    create(context) {
      const sourceCode = context.sourceCode
      const storeHookNames = getStoreHooks(context)
      if (storeHookNames.size === 0) return {}

      // field variable -> { storeName, setterVariable } for every field whose setter the same store read also gave
      const fieldReads = new Map()

      function variableOf(identifier) {
        let scope = sourceCode.getScope(identifier)
        for (; scope; scope = scope.upper) {
          const variable = scope.set.get(identifier.name)
          if (variable) return variable
        }
        return null
      }

      // fn's parameter index -> setter variable, for a function that calls setX(param) on that parameter
      function paramsHandedToSetter(fnNode) {
        const handed = new Map()
        // a function's params are declared on the function node itself, never on the param identifier
        const fnVariables = sourceCode.getDeclaredVariables(fnNode)
        fnNode.params.forEach((param, paramIndex) => {
          if (param.type !== "Identifier") return
          const paramVariable = fnVariables.find(variable => variable.name === param.name)
          if (!paramVariable) return
          for (const reference of paramVariable.references) {
            const call = reference.identifier.parent
            if (call.type !== "CallExpression" || call.arguments[0] !== reference.identifier) continue
            if (call.callee.type !== "Identifier") continue
            const calleeVariable = variableOf(call.callee)
            if (calleeVariable) handed.set(paramIndex, calleeVariable)
          }
        })
        return handed
      }

      return {
        VariableDeclarator(declarator) {
          const storeName = storeNameOfRead(declarator.init, storeHookNames)
          if (!storeName || declarator.id.type !== "ObjectPattern") return
          const declared = new Map(sourceCode.getDeclaredVariables(declarator).map(variable => [variable.name, variable]))
          for (const property of declarator.id.properties) {
            if (property.type !== "Property" || property.key.type !== "Identifier") continue
            const fieldName = property.key.name
            const setterKey = setterNameOf(fieldName)
            const setterProperty = declarator.id.properties.find(
              other => other.type === "Property" && other.key.type === "Identifier" && other.key.name === setterKey,
            )
            if (!setterProperty || setterProperty.value.type !== "Identifier" || property.value.type !== "Identifier") continue
            const fieldVariable = declared.get(property.value.name)
            const setterVariable = declared.get(setterProperty.value.name)
            if (fieldVariable && setterVariable) fieldReads.set(fieldVariable, { storeName, setterVariable, fieldName })
          }
        },

        "Program:exit"() {
          for (const [fieldVariable, { storeName, setterVariable, fieldName }] of fieldReads) {
            for (const reference of fieldVariable.references) {
              const call = reference.identifier.parent
              if (call.type !== "CallExpression" || call.arguments[0] !== reference.identifier) continue
              if (call.callee.type !== "Identifier" || !isInsideEffect(call)) continue
              const calleeVariable = variableOf(call.callee)
              if (!calleeVariable) continue

              // 1. setX(x)
              if (calleeVariable === setterVariable) {
                context.report({
                  node: call,
                  messageId: "setOwnValue",
                  data: { setterName: call.callee.name, fieldName, storeName },
                })
                continue
              }

              // 2. fn(x) - fn hands that parameter to setX
              const definition = calleeVariable.defs[0]
              const fnNode =
                definition && definition.node.type === "VariableDeclarator" ? definition.node.init : definition && definition.node
              if (!isFunction(fnNode)) continue
              const handed = paramsHandedToSetter(fnNode)
              if (handed.get(0) === setterVariable) {
                context.report({
                  node: call,
                  messageId: "setOwnValueThroughFn",
                  data: { fnName: call.callee.name, fieldName, setterName: setterVariable.name, storeName },
                })
              }
            }
          }
        },
      }
    },
  },
}
