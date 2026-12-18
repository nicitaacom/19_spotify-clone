"use strict"

// Native exhaustive-deps reads configuration options. A file can additionally name
// custom effect hooks in a rule comment. Only inspect the added hooks here.
const builtins = new Set(["useEffect", "useLayoutEffect", "useCallback", "useMemo", "useImperativeHandle"])

function extraHooks(source) {
  const patterns = []
  for (const comment of source.getAllComments()) {
    if (comment.type !== "Block") continue
    const option = /^\s*\w*lint\s+["']?react(?:-hooks)?\/exhaustive-deps["']?\s*:\s*\[\s*["']?(?:warn|error|1|2)["']?\s*,\s*\{[^}]*?["']?additionalHooks["']?\s*:\s*(["'])(.*?)\1/.exec(comment.value)
    if (!option) continue
    try {
      patterns.push(new RegExp(option[2].replaceAll("\\\\", "\\")))
    } catch {
      // An invalid pattern must not stop checks on the rest of the file.
    }
  }
  return patterns
}

function stableBinding(variable) {
  const declaration = variable.defs[0]?.node
  if (declaration?.type !== "VariableDeclarator") return false
  const init = declaration.init
  if (init?.type === "Literal" && declaration.parent.kind === "const") return true
  if (init?.type !== "CallExpression") return false
  const hook = init.callee.name ?? init.callee.property?.name
  if (hook === "useRef" || hook === "useEffectEvent") return true
  return ["useState", "useReducer", "useTransition"].includes(hook)
    && declaration.id.elements?.[1]?.name === variable.name
}

module.exports = {
  "inline-hook-dependencies": {
    meta: {
      type: "problem",
      schema: [],
      messages: { missing: "React Hook {{hook}} has missing dependencies: {{names}}." },
    },
    create(context) {
      const source = context.sourceCode
      const patterns = extraHooks(source)
      if (!patterns.length) return {}
      return {
        CallExpression(node) {
          const name = node.callee.name
          if (!name || builtins.has(name) || !patterns.some(pattern => pattern.test(name))) return
          const [callback, deps] = node.arguments
          if (deps?.type !== "ArrayExpression" || !["FunctionExpression", "ArrowFunctionExpression"].includes(callback?.type)) return
          const declared = deps.elements.filter(Boolean).map(dep => source.getText(dep))
          const missing = new Set()
          for (const { identifier, resolved } of source.getScope(callback).through) {
            if (!resolved || ["global", "module"].includes(resolved.scope.type) || stableBinding(resolved)) continue
            let expression = identifier
            while (expression.parent.type === "MemberExpression" && expression.parent.object === expression
              && !expression.parent.computed && expression.parent.property.name !== "current"
              && expression.parent.parent.type !== "CallExpression") expression = expression.parent
            const key = source.getText(expression).replaceAll("?.", ".")
            if (!declared.some(dep => key === dep || key.startsWith(dep + "."))) missing.add(key)
          }
          if (missing.size) context.report({ node: deps, messageId: "missing", data: { hook: name, names: [...missing].join(", ") } })
        },
      }
    },
  },
}
