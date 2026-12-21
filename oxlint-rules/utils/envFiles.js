"use strict"

const fs = require("node:fs")
const path = require("node:path")
const { findRepoRoot } = require("./findRepoRoot")

function readLines(root, filename) {
  const file = path.join(root, filename)
  if (!fs.lstatSync(file, { throwIfNoEntry: false })?.isFile()) return null
  return fs.readFileSync(file, "utf8").split(/\r?\n/)
}

function parseExampleEntries(root) {
  const lines = readLines(root, ".env.example")
  if (!lines) return null

  const entries = []
  const seen = new Set()
  let blanksAbove = 0
  for (const [index, line] of lines.entries()) {
    if (!line.trim()) {
      blanksAbove++
      continue
    }
    const match = /^(?:export\s+)?([A-Za-z_$][\w$]*)\s*=\s*([^\s#]*)/.exec(line.trim())
    if (match && !seen.has(match[1])) {
      seen.add(match[1])
      const hasValue = !["", "''", '""'].includes(match[2])
      entries.push({ name: match[1], hasValue, line: index + 1, blanksAbove })
    }
    blanksAbove = 0
  }
  return entries
}

// Use the editor buffer when linting env.d.ts itself. Other files use the saved declarations.
function parseDeclarations(lines) {
  if (!lines) return null
  const interfaceIndex = lines.findIndex(line => /\binterface\s+ProcessEnv\b/.test(line.split("//")[0]))
  if (interfaceIndex === -1) return null

  const declarations = []
  const seen = new Set()
  let depth = 0
  for (let index = interfaceIndex; index < lines.length; index++) {
    const line = lines[index].replace(/\/\/.*$/, "")
    if (line.includes("{")) depth++
    if (line.includes("}")) {
      depth--
      if (depth <= 0) break
    }
    const match = /^(\s*)([A-Za-z_$][\w$]*)\s*\??\s*:/.exec(line)
    if (match && !seen.has(match[2])) {
      seen.add(match[2])
      declarations.push({ name: match[2], line: index + 1, indent: match[1] })
    }
  }
  return { declarations, interfaceLine: interfaceIndex + 1 }
}

function getDeclarationFile(context) {
  const { filename, cwd, sourceCode } = context
  if (path.basename(filename) !== "env.d.ts") return null
  const root = findRepoRoot(filename, cwd)
  if (!root || path.resolve(cwd, filename) !== path.join(root, "env.d.ts")) return null
  const parsed = parseDeclarations(sourceCode.lines)
  return parsed && { root, sourceCode, ...parsed }
}

function getLineLoc(sourceCode, line) {
  return { start: { line, column: 0 }, end: { line, column: sourceCode.lines[line - 1].length } }
}

module.exports = { readLines, parseExampleEntries, parseDeclarations, getDeclarationFile, getLineLoc }
