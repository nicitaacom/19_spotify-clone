"use strict"

const { readLines } = require("../utils/envFiles")

// Oxlint does not pass Dockerfile or Compose to JS plugins. Collect the names
// and original line numbers for the rules that run on env.d.ts.
function collectReferences(references, line, lineNumber, key) {
  const names = new Set()
  if (key) names.add(key)
  // Include $NAME, ${NAME} and ${NAME:-default}. Compose escapes a dollar as $$.
  for (const match of line.matchAll(/\$\$|\$\{?([A-Za-z_]\w*)/g)) {
    if (match[1]) names.add(match[1])
  }
  for (const name of names) {
    if (!references.has(name)) references.set(name, lineNumber)
  }
}

function parseDockerfile(lines) {
  const args = new Map()
  const references = new Map()
  for (const [index, raw] of lines.entries()) {
    const line = raw.trim()
    if (!line || line.startsWith("#")) continue
    const name = /^ARG\s+([A-Za-z_]\w*)/i.exec(line)?.[1]
    if (name && !args.has(name)) args.set(name, index + 1)
    collectReferences(references, line, index + 1, name)
  }
  return {
    file: "Dockerfile",
    references,
    sections: [{ label: "ARG", build: true, entries: args }],
  }
}

function parseCompose(lines) {
  const args = new Map()
  const environment = new Map()
  const references = new Map()
  let entries
  let indent
  for (const [index, raw] of lines.entries()) {
    const line = raw.replace(/(?:^|\s+)#.*$/, "").trimEnd()
    if (!line) continue

    const header = /^(\s*)(args|environment):\s*$/.exec(line)
    if (header) {
      entries = header[2] === "args" ? args : environment
      indent = header[1].length
      continue
    }
    const text = line.trimStart()
    const depth = line.length - text.length
    if (depth < indent || (depth === indent && !text.startsWith("-"))) entries = undefined

    // Both "- NAME=value" and "NAME: value" declare a key in the current section.
    let name
    if (entries) {
      name = /^-\s+["']?([A-Za-z_]\w*)(?:=|["']?$)/.exec(text)?.[1] ??
        /^([A-Za-z_]\w*)\s*:/.exec(text)?.[1]
      if (name && !entries.has(name)) entries.set(name, index + 1)
    }
    collectReferences(references, line, index + 1, name)
  }
  return {
    file: "docker-compose.yml",
    references,
    sections: [
      { label: "build.args", build: true, entries: args },
      { label: "environment", build: false, entries: environment },
    ],
  }
}

function readDockerEnv(root) {
  const dockerfile = readLines(root, "Dockerfile")
  const compose = readLines(root, "docker-compose.yml")
  const files = []
  if (dockerfile) files.push(parseDockerfile(dockerfile))
  if (compose) files.push(parseCompose(compose))
  return files
}

module.exports = { readDockerEnv }
