"use strict"

const { getDeclarationFile, getLineLoc, parseExampleEntries } = require("../utils/envFiles")
const { readDockerEnv } = require("./compose-env-processor")

// Only NEXT_PUBLIC_* keys belong in the Next.js build. Coolify supplies
// server credentials at runtime through Compose's environment section.
function checkSection(context, file, section, exampleNames, location) {
  const { label, build, entries } = section
  let anchor
  for (const name of exampleNames) {
    if (build && !name.startsWith("NEXT_PUBLIC_")) {
      if (entries.has(name)) {
        context.report({
          loc: location(name),
          messageId: "serverBuildArg",
          data: { file, label, name, line: entries.get(name) },
        })
      }
      continue
    }
    if (entries.has(name)) {
      anchor = name
      continue
    }

    const position = anchor ? `after "${anchor}"` : "at the top"
    const pasteText = label === "ARG" ? `ARG ${name}\nENV ${name}=$${name}` : `- ${name}=\${${name}}`
    context.report({
      loc: location(name),
      messageId: "missingEntry",
      data: { file, label, name, position, pasteText },
    })
  }

  // Check each section independently. A public key can appear at build time
  // and at runtime, in different positions among the server-only keys.
  const rank = new Map(exampleNames.map((name, index) => [name, index]))
  let previous
  for (const [name, line] of entries) {
    if (!rank.has(name)) continue
    if (previous && rank.get(previous) > rank.get(name)) {
      context.report({
        loc: location(name),
        messageId: "wrongOrder",
        data: { file, label, line, name, previous },
      })
      break
    }
    previous = name
  }
}

module.exports = {
  "docker-envs-sync": {
    meta: {
      type: "problem",
      docs: { description: "check Docker build arguments and runtime variables against .env.example" },
      schema: [],
      messages: {
        missingEntry: '{{file}} {{label}} is missing "{{name}}". Add this {{position}}.\n{{pasteText}}',
        serverBuildArg: '{{file}} line {{line}} passes "{{name}}" in {{label}}. Keep it in the runtime environment only.',
        wrongOrder: '{{file}} line {{line}} in {{label}} should list "{{name}}" before "{{previous}}" to match .env.example.',
      },
    },
    create(context) {
      const parsed = getDeclarationFile(context)
      if (!parsed) return {}
      const entries = parseExampleEntries(parsed.root)
      if (!entries) return {}

      return {
        Program() {
          const names = entries.map(entry => entry.name).filter(name => name !== "NODE_ENV")
          const lines = new Map(parsed.declarations.map(({ name, line }) => [name, line]))
          const location = name => getLineLoc(parsed.sourceCode, lines.get(name) ?? parsed.interfaceLine)
          for (const { file, sections } of readDockerEnv(parsed.root)) {
            for (const section of sections) checkSection(context, file, section, names, location)
          }
        },
      }
    },
  },
}
