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

function getCustomHook(fn, filename) {
  const id = fn.parent.type === "VariableDeclarator" ? fn.parent.id : fn.id
  const name = getFunctionName(fn) ?? (fn.parent.type === "ExportDefaultDeclaration"
    ? basename(filename, extname(filename))
    : undefined)
  if (/^use[A-Z]/.test(name)) return { name, node: id ?? fn }
}

function calleeName(call) {
  if (call?.type !== "CallExpression") return
  const { callee } = call
  return callee.type === "Identifier" ? callee.name : callee.property?.name
}

function ownerNameOf(fn) {
  if (fn.id) return fn.id.name
  return getFunctionName(fn.parent.type === "CallExpression" ? fn.parent : fn)
}

function nearestEnclosingFunction(node) {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (isFunction(parent)) return parent
  }
}

// Find the callback that contains a read, stopping at the component or hook that owns it.
function outermostNestedFunction(node, owner) {
  let callback = null
  for (let parent = node.parent; parent && parent !== owner; parent = parent.parent) {
    if (isFunction(parent)) callback = parent
  }
  return callback
}

const dependencyHooks = new Set(["useEffect", "useLayoutEffect", "useInsertionEffect", "useCallback", "useMemo"])

function depsHookOf(node) {
  // A dependency can be a whole object or a property read such as player?.activeId.
  while (node.parent?.type === "ChainExpression" ||
    (node.parent?.type === "MemberExpression" && node.parent.object === node)) {
    node = node.parent
  }
  const array = node.parent
  if (array?.type !== "ArrayExpression" || array.parent?.arguments?.[1] !== array) return
  const name = calleeName(array.parent)
  if (dependencyHooks.has(name)) return name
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

module.exports = {
  getComponentName, getCustomHook, getFunctionName, isFunction, walk,
  calleeName, ownerNameOf, nearestEnclosingFunction, outermostNestedFunction, depsHookOf,
}
