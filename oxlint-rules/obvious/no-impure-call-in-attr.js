"use strict"

// A non-deterministic call (nanoid(), Math.random(), Date.now(), crypto.randomUUID()) written
// directly in a JSX attribute value re-runs on EVERY render and returns a different result each
// time, even though nothing the user did caused it - the attribute silently changes value on its
// own. Same underlying bug as no-random-jsx-key, extended to every attribute except "key" (that
// one already has its own rule) and event handlers ("on[A-Z]" - onClick={someFn()} is a different,
// separately-caught bug: it calls someFn immediately during render instead of on click, see
// no-void-only-jsx-handler).
//
// Bad (id changes every render, breaks any code comparing it across renders):
//   <input id={nanoid()} />
// Bad (same bug, one level indirect):
//   const id = nanoid()
//   return <input id={id} />
// Good (computed once, stored in state, or passed down as a stable prop):
//   const [id] = useState(() => nanoid())
//   return <input id={id} />

const IMPURE_CALL_NAMES = new Set(["nanoid", "uuid", "uuidv4", "v4", "randomUUID", "now"])

function getImpureCallName(node) {
  if (!node || node.type !== "CallExpression") return null
  const callee = node.callee
  if (callee.type === "Identifier") return IMPURE_CALL_NAMES.has(callee.name) ? callee.name : null
  if (callee.type === "MemberExpression" && callee.property.type === "Identifier") {
    if (callee.property.name === "randomUUID") return "randomUUID"
    if (callee.object.type === "Identifier" && callee.object.name === "Math" && callee.property.name === "random") {
      return "Math.random"
    }
    if (callee.object.type === "Identifier" && callee.object.name === "Date" && callee.property.name === "now") {
      return "Date.now"
    }
  }
  return null
}

function findScopeVariable(name, scopeManager) {
  for (const scope of scopeManager.scopes) {
    const variable = scope.variables.find(item => item.name === name)
    if (variable) return variable
  }
  return null
}

// Only flags a variable whose OWN declaration directly calls an impure function (const id =
// nanoid()) - a variable merely assigned from a prop/param isn't this rule's concern.
function findImpureCallNameForVariable(variable) {
  if (!variable) return null
  for (const def of variable.defs) {
    if (def.type !== "Variable" || !def.node.init) continue
    const fnName = getImpureCallName(def.node.init)
    if (fnName) return fnName
  }
  return null
}

function isEventHandlerAttribute(attrName) {
  return /^on[A-Z]/.test(attrName)
}

module.exports = {
  "no-impure-call-in-attr": {
    meta: {
      type: "problem",
      docs: {
        description:
          "disallow a non-deterministic call (nanoid()/Math.random()/Date.now()/crypto.randomUUID()) written directly in a JSX attribute - it re-runs and changes value on every render",
      },
      schema: [],
      messages: {
        impureCall:
          '"{{attrName}}" is set to "{{source}}" - {{fnName}}() generates a NEW value every render, so this attribute silently changes on its own. Compute it once (e.g. useState(() => {{fnName}}())) and pass the stable result down instead.',
      },
    },
    create(context) {
      const sourceCode = context.sourceCode ?? context.getSourceCode()

      return {
        JSXAttribute(node) {
          if (node.name.type !== "JSXIdentifier") return
          const attrName = node.name.name
          if (attrName === "key" || isEventHandlerAttribute(attrName)) return

          const value = node.value
          if (!value || value.type !== "JSXExpressionContainer") return
          const expression = value.expression

          const directFnName = getImpureCallName(expression)
          if (directFnName) {
            context.report({
              node: value,
              messageId: "impureCall",
              data: { attrName, source: sourceCode.getText(expression), fnName: directFnName },
            })
            return
          }

          if (expression.type === "Identifier") {
            const variable = findScopeVariable(expression.name, sourceCode.scopeManager)
            const fnName = findImpureCallNameForVariable(variable)
            if (fnName) {
              context.report({ node: value, messageId: "impureCall", data: { attrName, source: expression.name, fnName } })
            }
          }
        },
      }
    },
  },
}
