"use strict"

const { readdirSync, readFileSync } = require("node:fs")
const { basename, dirname, join, resolve } = require("node:path")
const { getZustandStores } = require("./zustandStores")

const excluded = new Set(["build", "coverage", "dist", "node_modules", "out", "oxlint-rules", "public", "output", "worktrees"])
const filesByRoot = new Map()
const hooksByProgram = new WeakMap()

// The app also has top-level hooks/, components/ and store/. Never follow symlinks
// or use an import path as a filename to read outside the project.
function projectFiles(root, includeTests = false) {
  const key = includeTests ? root + ":tests" : root
  if (filesByRoot.has(key)) return filesByRoot.get(key)
  const files = new Map()
  function collect(directory) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (entry.name.startsWith(".") || excluded.has(entry.name)) continue
      if (!includeTests && /^(?:tests?|.*\.(?:test|spec)\.[cm]?[jt]sx?)$/.test(entry.name)) continue
      const file = join(directory, entry.name)
      if (entry.isDirectory()) collect(file)
      if (!entry.isFile() || !/\.(?:[cm]?[jt]s|[jt]sx)$/.test(entry.name) || /\.d\.[cm]?ts$/.test(entry.name)) continue
      files.set(file, {
        file,
        get content() {
          return this.text ??= readFileSync(file, "utf8")
        },
      })
    }
  }
  collect(root)
  filesByRoot.set(key, files)
  return files
}

function storeNames(module) {
  if (module.hooks) return module.hooks
  const names = new Set()
  module.hooks = names
  if (!/from\s*["']zustand(?:\/[^"']*)?["']/.test(module.content)) return names
  const factories = new Set(["create", "createStore"])
  for (const [, alias] of module.content.matchAll(/\bcreate(?:Store)?\s+as\s+(\w+)/g)) factories.add(alias)
  for (const [, name, callee] of module.content.matchAll(/\bconst\s+(\w+)\s*=\s*(\w+)\s*[<(]/g)) {
    if (!factories.has(callee)) continue
    names.add(name)
    if (!/^use[A-Z]/.test(name)) factories.add(name)
  }
  return names
}

function importedStoreNames(context, source) {
  const base = source.startsWith("@/") ? resolve(context.cwd, source.slice(2)) : resolve(dirname(context.filename), source)
  const files = projectFiles(context.cwd)
  for (const extension of ["", ".ts", ".tsx", ".js", ".jsx", "/index.ts", "/index.tsx"]) {
    const module = files.get(base + extension)
    if (module) return storeNames(module)
  }
}

function isImportedStore(context, binding) {
  const { node, parent } = binding
  if (getStoreHooks(context).has(node.local.name)) return true
  const source = parent.source.value
  if (!source.startsWith(".") && !source.startsWith("@/")) return false
  const original = node.imported?.name ?? basename(source).replace(/\.[jt]sx?$/, "")
  return importedStoreNames(context, source)?.has(original) ?? false
}

function getStoreHooks(context) {
  const program = context.sourceCode.ast
  if (hooksByProgram.has(program)) return hooksByProgram.get(program)
  const hooks = new Map()
  for (const { id } of getZustandStores(context.sourceCode)) {
    if (id?.type === "Identifier" && /^use[A-Z]/.test(id.name)) hooks.set(id.name, basename(context.filename))
  }
  for (const node of program.body) {
    if (node.type !== "ImportDeclaration" || node.importKind === "type") continue
    const source = node.source.value
    const storePath = /(?:^|\/)(?:stores?|zustand)(?:\/|$)/i.test(source)
    if (source === "zustand" || source.startsWith("zustand/")) continue
    if (!storePath && !source.startsWith(".") && !source.startsWith("@/")) continue
    for (const specifier of node.specifiers) {
      if (specifier.type === "ImportNamespaceSpecifier" || specifier.importKind === "type") continue
      const name = specifier.local.name
      const original = specifier.imported?.name ?? basename(source).replace(/\.[jt]sx?$/, "")
      if (!/^use[A-Z]/.test(original) && !/^use[A-Z]/.test(name)) continue
      const declared = !storePath && importedStoreNames(context, source)
      if (storePath || declared?.has(original) || declared?.has(name)) hooks.set(name, source)
    }
  }
  hooksByProgram.set(program, hooks)
  return hooks
}

module.exports = { getStoreHooks, isImportedStore, projectFiles }
