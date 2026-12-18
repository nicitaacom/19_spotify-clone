"use strict"

// React's `key` prop must stay STABLE for the same logical row across renders - it's how React
// matches old and new elements during reconciliation. A random-id generator called fresh inside
// render (nanoid(), uuid(), crypto.randomUUID(), Math.random()) produces a DIFFERENT value every
// render, so React sees every row as brand new every time - it throws away and remounts the whole
// subtree instead of updating it, defeating both reconciliation and any memo() on the row.
//
// Bad (key regenerates every render):
//   {items.map((item, index) => <ItemRow key={nanoid()} item={item} />)}
// Bad (same bug, one level indirect):
//   {items.map((item, index) => {
//     const uuid = nanoid()
//     return <ItemRow key={uuid} item={item} />
//   })}
// Good (stable key derived from the item's own real identity):
//   {items.map(item => <ItemRow key={item.id} item={item} />)}
// Good (fixed-length list with no real per-item identity - the array index IS stable):
//   {Array.from({ length: 7 }).map((_, index) => <SkeletonRow key={index} index={index} />)}

const RANDOM_CALL_NAMES = new Set(["nanoid", "uuid", "uuidv4", "v4", "randomUUID"])

function getRandomCallName(node) {
  if (!node || node.type !== "CallExpression") return null
  const callee = node.callee
  if (callee.type === "Identifier") return RANDOM_CALL_NAMES.has(callee.name) ? callee.name : null
  if (callee.type === "MemberExpression" && callee.property.type === "Identifier") {
    if (callee.property.name === "randomUUID") return "randomUUID"
    if (callee.object.type === "Identifier" && callee.object.name === "Math" && callee.property.name === "random") {
      return "Math.random"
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

// Only flags a variable whose OWN declaration directly calls a random generator (const uuid =
// nanoid()) - a variable merely assigned from a prop/param isn't this rule's concern.
function findRandomCallNameForVariable(variable) {
  if (!variable) return null
  for (const def of variable.defs) {
    if (def.type !== "Variable" || !def.node.init) continue
    const fnName = getRandomCallName(def.node.init)
    if (fnName) return fnName
  }
  return null
}

module.exports = {
  "no-random-jsx-key": {
    meta: {
      type: "problem",
      docs: {
        description:
          "disallow a JSX key generated fresh on every render (nanoid()/uuid()/crypto.randomUUID()/Math.random()) - key must stay stable across renders",
      },
      schema: [],
      messages: {
        randomKey:
          '"key" is set to "{{source}}" - {{fnName}}() generates a NEW value every render, so React treats this element as brand new every time and remounts the whole subtree instead of reconciling it. Use a stable id from the item itself (e.g. "item.id"), or the array index for a fixed-length list with no real per-item identity.',
      },
    },
    create(context) {
      const sourceCode = context.sourceCode ?? context.getSourceCode()

      return {
        JSXAttribute(node) {
          if (node.name.type !== "JSXIdentifier" || node.name.name !== "key") return
          const value = node.value
          if (!value || value.type !== "JSXExpressionContainer") return
          const expression = value.expression

          const directFnName = getRandomCallName(expression)
          if (directFnName) {
            context.report({
              node: value,
              messageId: "randomKey",
              data: { source: sourceCode.getText(expression), fnName: directFnName },
            })
            return
          }

          if (expression.type === "Identifier") {
            const variable = findScopeVariable(expression.name, sourceCode.scopeManager)
            const fnName = findRandomCallNameForVariable(variable)
            if (fnName) {
              context.report({ node: value, messageId: "randomKey", data: { source: expression.name, fnName } })
            }
          }
        },
      }
    },
  },
}
