"use strict"

const DERIVED_EXPRESSIONS = new Set(["BinaryExpression", "ConditionalExpression", "LogicalExpression", "TemplateLiteral"])

function isDerivedValue(node) {
  if (DERIVED_EXPRESSIONS.has(node?.type)) return true
  if (node?.type === "ChainExpression") return isDerivedValue(node.expression)
  if (node?.type === "MemberExpression") return isDerivedValue(node.object)
  if (node?.type !== "CallExpression") return false
  const name = node.callee.name ?? node.callee.property?.name
  return !/^use[A-Z0-9]/.test(name ?? "")
}

function isLocalHook(callee, sourceCode) {
  if (callee.type !== "Identifier" || !/^use[A-Z0-9]/.test(callee.name)) return false
  for (let scope = sourceCode.getScope(callee); scope; scope = scope.upper) {
    const binding = scope.set.get(callee.name)
    if (!binding) continue
    const definition = binding.defs[0]
    if (definition?.type !== "ImportBinding") return Boolean(definition)
    return /^(\.|@\/)/.test(definition.parent.source.value)
  }
  return false
}

module.exports = {
  "no-pointless-prop": {
    meta: {
      type: "suggestion",
      docs: { description: "Move a derived value into the local hook that uses it" },
      schema: [],
      messages: {
        moveIntoHook: 'Compute "{{name}}" inside {{hook}}. Pass the original inputs to the hook.',
      },
    },
    create(context) {
      const { sourceCode } = context
      return {
        VariableDeclarator(node) {
          if (node.parent.kind !== "const" || node.parent.parent.type !== "BlockStatement") return
          if (node.id.type !== "Identifier" || !isDerivedValue(node.init)) return

          const [binding] = sourceCode.getDeclaredVariables(node)
          const reads = binding?.references.filter(reference => reference.isRead()) ?? []
          if (reads.length !== 1 || reads[0].from.variableScope !== binding.scope.variableScope) return

          const input = reads[0].identifier
          const call = input.parent
          if (call.type !== "CallExpression" || !call.arguments.includes(input) || !isLocalHook(call.callee, sourceCode))
            return

          context.report({
            node: node.id,
            messageId: "moveIntoHook",
            data: { name: node.id.name, hook: call.callee.name },
          })
        },
      }
    },
  },
}
