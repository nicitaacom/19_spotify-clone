"use strict"

const { isFunction, walk } = require("./utils/componentFunctions")

function isElement(expression) {
  if (!expression) return false
  if (expression.type === "JSXElement" || expression.type === "JSXFragment") return true
  if (expression.type === "ConditionalExpression") return isElement(expression.consequent) || isElement(expression.alternate)
  if (expression.type === "LogicalExpression") return isElement(expression.right)
  return expression.type === "CallExpression" && expression.callee.object?.name === "React"
    && expression.callee.property?.name === "createElement"
}

function returnsElement(fn, visitorKeys) {
  if (fn.body.type !== "BlockStatement") return isElement(fn.body)
  let found = false
  walk(fn.body, visitorKeys, node => {
    if (found || isFunction(node)) return false
    if (node.type === "ReturnStatement") found = isElement(node.argument)
  })
  return found
}

module.exports = {
  "jsx-uses-react": {
    meta: { type: "problem", schema: [] },
    create({ sourceCode }) {
      const comments = sourceCode.getAllComments().map(comment => comment.value).join("\n")
      const factory = /@jsx\s+([\w$]+)/.exec(comments)?.[1] ?? "React"
      const fragment = /@jsxFrag\s+([\w$]+)/.exec(comments)?.[1] ?? "Fragment"
      return {
        JSXOpeningElement(node) {
          sourceCode.markVariableAsUsed(factory, node)
        },
        JSXOpeningFragment(node) {
          sourceCode.markVariableAsUsed(factory, node)
          sourceCode.markVariableAsUsed(fragment, node)
        },
      }
    },
  },
  "jsx-uses-vars": {
    meta: { type: "problem", schema: [] },
    create({ sourceCode }) {
      return {
        JSXOpeningElement(node) {
          let tag = node.name
          if (tag.type === "JSXNamespacedName" || /^[a-z]/.test(tag.name ?? "")) return
          while (tag.type === "JSXMemberExpression") tag = tag.object
          sourceCode.markVariableAsUsed(tag.name, node)
        },
      }
    },
  },
  "display-name": {
    meta: {
      type: "problem",
      schema: [],
      messages: { missing: "Component definition is missing display name" },
    },
    create(context) {
      const named = new Set()
      const wrappers = []
      function checkAnonymous(fn) {
        if (fn.id) return
        // A returned component needs a name, just like an anonymous default export.
        if (!["ReturnStatement", "ExportDefaultDeclaration"].includes(fn.parent.type)) return
        if (returnsElement(fn, context.sourceCode.visitorKeys)) context.report({ node: fn, messageId: "missing" })
      }
      return {
        FunctionDeclaration: checkAnonymous,
        FunctionExpression: checkAnonymous,
        ArrowFunctionExpression: checkAnonymous,
        AssignmentExpression({ left }) {
          if (left.property?.name === "displayName") named.add(left.object.name)
        },
        CallExpression(node) {
          const { callee, arguments: [render] } = node
          if (!["memo", "forwardRef"].includes(callee.name ?? callee.property?.name)) return
          if (callee.object && callee.object.name !== "React") return
          if (isFunction(render) && !render.id && node.parent.type !== "CallExpression") wrappers.push(node)
        },
        "Program:exit"() {
          for (const node of wrappers) {
            if (!named.has(node.parent.id?.name)) context.report({ node, messageId: "missing" })
          }
        },
      }
    },
  },
}
