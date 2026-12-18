"use strict"

const path = require("node:path")
const ts = require("typescript")
const { projectFiles } = require("./zustandFiles")

const graphs = new WeakMap()

// Resolve only names already present in the source index. Never read a path supplied by an import.
function resolveModule(files, root, file, source) {
  if (!source.startsWith("@/") && !source.startsWith(".")) return
  const base = source.startsWith("@/") ? path.resolve(root, source.slice(2)) : path.resolve(path.dirname(file), source)
  if (files.has(base)) return base
  const stem = base.replace(/\.jsx?$/, "")
  for (const ext of [".ts", ".tsx", ".js", ".jsx", ".mts", ".cts", ".mjs", ".cjs"]) {
    if (files.has(stem + ext)) return stem + ext
    const index = path.join(stem, "index" + ext)
    if (files.has(index)) return index
  }
}

function importGraph(root) {
  const files = projectFiles(root, true)
  if (graphs.has(files)) return graphs.get(files)
  const graph = new Map()
  for (const { file, content } of files.values()) {
    if (!/\b(import|export|require)\b/.test(content)) continue
    const add = (source, name, forwarded) => {
      const target = resolveModule(files, root, file, source)
      if (!target) return
      if (!graph.has(target)) graph.set(target, [])
      graph.get(target).push({ file, name, forwarded })
    }

    // Parse in memory without resolving a tsconfig or asking TypeScript to open any imports.
    const tree = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true)
    const namespaces = new Map()
    function visit(node) {
      if (ts.isImportDeclaration(node)) {
        const bindings = node.importClause?.namedBindings
        if (node.importClause?.name) add(node.moduleSpecifier.text, "default")
        if (bindings && ts.isNamespaceImport(bindings)) namespaces.set(bindings.name.text, node.moduleSpecifier.text)
        for (const specifier of bindings?.elements ?? []) {
          add(node.moduleSpecifier.text, (specifier.propertyName ?? specifier.name).text)
        }
      } else if (ts.isIdentifier(node) && namespaces.has(node.text) && !ts.isNamespaceImport(node.parent)) {
        const member = node.parent
        const property = ts.isPropertyAccessExpression(member) && member.expression === node
          ? member.name.text : "*"
        add(namespaces.get(node.text), property)
      } else if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
        if (!node.exportClause) add(node.moduleSpecifier.text, "*", "*")
        for (const specifier of node.exportClause?.elements ?? []) {
          add(node.moduleSpecifier.text, (specifier.propertyName ?? specifier.name).text, specifier.name.text)
        }
      } else if (ts.isImportTypeNode(node) && node.argument.literal?.text) {
        add(node.argument.literal.text, node.qualifier?.text ?? "*")
      } else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) && node.expression.text === "require"))) {
        const arg = node.arguments[0]
        if (arg && ts.isStringLiteralLike(arg)) add(arg.text, "*")
      }
      ts.forEachChild(node, visit)
    }
    visit(tree)
  }
  graphs.set(files, graph)
  return graph
}

// An index re-export passes the name on. Count real readers once, even through aliases and cycles.
function filesImportingName(root, filename, name) {
  const graph = importGraph(root)
  const ownFile = path.resolve(root, filename)
  const readers = new Set()
  const visited = new Set()
  function collect(file, symbol) {
    const key = file + "#" + symbol
    if (visited.has(key)) return
    visited.add(key)
    for (const edge of graph.get(file) ?? []) {
      if (edge.name !== symbol && edge.name !== "*") continue
      if (edge.forwarded) collect(edge.file, edge.forwarded === "*" ? symbol : edge.forwarded)
      else if (edge.file !== ownFile) readers.add(edge.file)
    }
  }
  collect(ownFile, name)
  return [...readers]
}

module.exports = { filesImportingName }
