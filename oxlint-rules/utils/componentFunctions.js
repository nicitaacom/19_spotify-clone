"use strict"

const { basename, extname } = require("node:path")

const FUNCTION_TYPES = new Set(["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"])

function isFunction(node) {
  return FUNCTION_TYPES.has(node?.type)
}

function walk(node, visitorKeys, visit) {
  if (!node || visit(node) === false) return
  for (const key of visitorKeys[node.type] ?? []) {
    const child = node[key]
    if (Array.isArray(child)) {
      for (const item of child) walk(item, visitorKeys, visit)
    } else {
      walk(child, visitorKeys, visit)
    }
  }
}

function getFunctionName(node) {
  const parent = node.parent
  if (parent?.type === "VariableDeclarator" && parent.id.type === "Identifier") return parent.id.name
  return node.id?.name
}

function getComponentName(node, context) {
  const extension = extname(context.filename)
  if (extension !== ".tsx" && extension !== ".jsx") return

  const parent = node.parent
  const wrapper = parent?.type === "CallExpression" &&
    /^(memo|forwardRef)$/.test(parent.callee.name ?? parent.callee.property?.name)
    ? parent
    : node
  const declaredName = getFunctionName(wrapper) ?? getFunctionName(node)
  const isDefault = wrapper.parent?.type === "ExportDefaultDeclaration"
  if (!isDefault && !/^[A-Z]/.test(declaredName ?? "")) return

  let rendersJsx = false
  walk(node.body, context.sourceCode.visitorKeys, child => {
    if (rendersJsx || isFunction(child)) return false
    if (child.type === "JSXElement" || child.type === "JSXFragment") rendersJsx = true
  })

  if (!rendersJsx) return
  const name = declaredName ?? basename(context.filename, extension)
  return name[0].toUpperCase() + name.slice(1)
}

module.exports = { getComponentName, getFunctionName, isFunction, walk }
