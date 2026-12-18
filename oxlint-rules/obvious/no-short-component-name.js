"use strict"

// A functional component named with 1-2 letters (`function W(...)`, `const S = (...) => ...`) reads
// as a mystery at every call site (`<W h={20}>`, `<S w={40} circle />`) - a filename or a nearby
// comment can hint at what it's for, but the component itself doesn't say it. Unexported/local-only
// components are not skipped - a private helper still gets called by name throughout the file.
//
// Bad:
//   function W({ h, mt, children }: WProps) {
//     return <div style={{ height: h, marginTop: mt }}>{children}</div>
//   }
// Good:
//   function SkeletonBox({ h, mt, children }: SkeletonBoxProps) {
//     return <div style={{ height: h, marginTop: mt }}>{children}</div>
//   }
const MIN_COMPONENT_NAME_LENGTH = 3

function isPascalCase(name) {
  return /^[A-Z]/.test(name)
}

function containsJSX(node) {
  let found = false
  function walk(current) {
    if (!current || typeof current.type !== "string" || found) return
    if (current.type === "JSXElement" || current.type === "JSXFragment") {
      found = true
      return
    }
    for (const key in current) {
      if (key === "parent") continue
      const value = current[key]
      if (Array.isArray(value)) value.forEach(walk)
      else if (value && typeof value.type === "string") walk(value)
    }
  }
  walk(node)
  return found
}

// Unwraps memo(...)/forwardRef(...) to the function they actually wrap - "const W =
// memo(function W(...) {...})" is still W being a component, not memo/forwardRef - same helper as
// one-liner-component-props-interface.js.
function unwrapKnownComponentWrapper(node) {
  let current = node
  while (
    current &&
    current.type === "CallExpression" &&
    current.callee.type === "Identifier" &&
    (current.callee.name === "memo" || current.callee.name === "forwardRef")
  ) {
    current = current.arguments[0]
  }
  return current
}

module.exports = {
  "no-short-component-name": {
    meta: {
      type: "problem",
      docs: {
        description: `require functional component names to be at least ${MIN_COMPONENT_NAME_LENGTH} characters`,
      },
      schema: [],
      messages: {
        shortName:
          'Component name "{{name}}" is only {{length}} character(s) - name it for what it renders (e.g. "SkeletonBox", "Wrapper"), not a 1-2 letter placeholder. Min ' +
          MIN_COMPONENT_NAME_LENGTH +
          " characters.",
      },
    },
    create(context) {
      function check(nameNode, functionNode) {
        const name = nameNode.name
        if (!isPascalCase(name)) return
        if (name.length >= MIN_COMPONENT_NAME_LENGTH) return
        if (!containsJSX(functionNode.body)) return
        context.report({ node: nameNode, messageId: "shortName", data: { name, length: String(name.length) } })
      }

      return {
        FunctionDeclaration(node) {
          if (node.id) check(node.id, node)
        },
        VariableDeclarator(node) {
          if (node.id.type !== "Identifier") return
          const target = unwrapKnownComponentWrapper(node.init)
          if (!target) return
          if (target.type === "FunctionExpression" || target.type === "ArrowFunctionExpression") {
            check(node.id, target)
          }
        },
      }
    },
  },
}
