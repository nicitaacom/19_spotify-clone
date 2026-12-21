"use strict"

const path = require("node:path")
const { findRepoRoot } = require("../utils/findRepoRoot")
const { getDeclarationFile, getLineLoc, parseDeclarations, readLines } = require("../utils/envFiles")
const { readDockerEnv } = require("./compose-env-processor")

// NEXT_PUBLIC_SITE_URL is an optional host-provided fallback in getURL.
const HOST_NAMES = new Set(["NODE_ENV", "NEXT_PUBLIC_SITE_URL"])

function checkDockerReferences(context, parsed) {
  const declared = new Set(parsed.declarations.map(entry => entry.name))
  for (const { file, references } of readDockerEnv(parsed.root)) {
    for (const [name, line] of references) {
      if (HOST_NAMES.has(name) || declared.has(name)) continue
      context.report({
        loc: getLineLoc(parsed.sourceCode, parsed.interfaceLine),
        messageId: "undeclaredDockerUsage",
        data: { file, line, name },
      })
    }
  }
}

module.exports = {
  "no-used-not-defined-envs": {
    meta: {
      type: "problem",
      docs: { description: "report environment variables used without a ProcessEnv declaration" },
      schema: [],
      messages: {
        undeclaredUsage:
          'ProcessEnv has no declaration for "{{name}}". Check the spelling or add it to env.d.ts and .env.example.',
        undeclaredDockerUsage:
          '{{file}} line {{line}} uses "{{name}}" without a ProcessEnv declaration. Check the spelling or declare it in env.d.ts.',
      },
    },
    create(context) {
      if (path.basename(context.filename) === "env.d.ts") {
        const parsed = getDeclarationFile(context)
        return parsed ? { Program: () => checkDockerReferences(context, parsed) } : {}
      }

      // Load once per file with a read, so edits to env.d.ts are picked up by the next lint.
      let declared
      return {
        "MemberExpression[object.object.name='process'][object.property.name='env'][object.computed=false]"(node) {
          const name = node.computed ? node.property.value : node.property.name
          if (typeof name !== "string" || name === "NODE_ENV") return
          if (!declared) {
            const root = findRepoRoot(context.filename, context.cwd)
            if (!root) return
            const parsed = parseDeclarations(readLines(root, "env.d.ts"))
            declared = new Set(parsed?.declarations.map(entry => entry.name))
          }
          if (declared.has(name)) return
          context.report({ node, messageId: "undeclaredUsage", data: { name } })
        },
      }
    },
  },
}
