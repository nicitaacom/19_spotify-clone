"use strict"

const path = require("node:path")
const { getDeclarationFile, getLineLoc, parseExampleEntries } = require("../utils/envFiles")
const { projectFiles } = require("../utils/zustandFiles")

// Match whole names to include destructuring and string lookups. A catalogue
// lists every key even when nothing else reads it.
function collectUsedNames(root) {
  const names = new Set()
  for (const source of projectFiles(root, true).values()) {
    const file = path.relative(root, source.file)
    if (path.basename(file) === "checkKeys.ts") continue
    // Match the source scope of no-used-not-defined-envs. Examples in lint
    // tests and keys used only by the separate backup worker do not count.
    if (!/\.[cm]?tsx?$/.test(file) && !/^(app|libs)[\\/]/.test(file)) continue
    for (const name of source.content.match(/[A-Za-z_$][\w$]*/g) ?? []) names.add(name)
  }
  return names
}

module.exports = {
  "no-unused-defined-envs": {
    meta: {
      type: "suggestion",
      docs: { description: "report ProcessEnv declarations unused by project sources" },
      schema: [],
      messages: {
        unusedDeclaration:
          'No source file uses "{{name}}". Check external consumers before removing it from env.d.ts and .env.example.',
        unusedDeclarationNoExampleLine:
          'No source file uses "{{name}}" and .env.example omits it. Check external consumers before removing it from env.d.ts.',
      },
    },
    create(context) {
      const parsed = getDeclarationFile(context)
      if (!parsed) return {}

      return {
        Program() {
          const used = collectUsedNames(parsed.root)
          const examples = new Set(parseExampleEntries(parsed.root)?.map(entry => entry.name))
          for (const { name, line } of parsed.declarations) {
            if (used.has(name)) continue
            context.report({
              loc: getLineLoc(parsed.sourceCode, line),
              messageId: examples.has(name) ? "unusedDeclaration" : "unusedDeclarationNoExampleLine",
              data: { name },
            })
          }
        },
      }
    },
  },
}
