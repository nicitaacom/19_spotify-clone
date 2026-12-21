"use strict"

const { getDeclarationFile, getLineLoc, parseExampleEntries } = require("../utils/envFiles")

const GROUPS = [
  { rank: 0, label: "site URL", matches: name => /URL$/.test(name) && /(PRODUCTION|SITE)/.test(name) },
  { rank: 1, label: "Supabase", matches: name => name.includes("SUPABASE") },
  { rank: 2, label: "Redis/Upstash", matches: name => name.includes("UPSTASH") || name.includes("REDIS") },
  // S3 is an AWS service, so an S3_* variable belongs with the AWS keys that reach it
  { rank: 3, label: "AWS", matches: name => name.includes("AWS") || name.startsWith("S3_") },
  { rank: 4, label: "Pusher", matches: name => name.includes("PUSHER") },
  // Telegram/Discord webhooks send alerts out - that is what "notifications" means here
  { rank: 5, label: "notifications", matches: name => name.includes("TELEGRAM") || name.includes("DISCORD") },
  { rank: 6, label: "payments", matches: name => name.includes("STRIPE") },
]

const OTHER_GROUP = { rank: 7, label: "everything else" }
const CONFIG_GROUP = { rank: 8, label: "config" }
const FALLBACK_INDENT = "      "

function getGroup({ name, hasValue }) {
  const named = GROUPS.find(group => group.matches(name))
  if (named) return named
  return hasValue && !name.endsWith("URL") ? CONFIG_GROUP : OTHER_GROUP
}

// A declaration with its own comment above it is left for a person to move by hand - shifting the
// declaration line alone would leave the comment stranded on a variable it no longer describes.
function isMovableLine(sourceCode, line) {
  const above = (sourceCode.lines[line - 2] ?? "").trim()

  return !above.startsWith("//") && !above.startsWith("*") && !above.startsWith("/*")
}

// Cuts one declaration line out and re-inserts it after another line. Both ranges are indices into
// the ORIGINAL text, which is what Oxlint applies fixes against, so the remove and the insert never
// shift each other. Only one move is attached per pass: two declarations landing on the same anchor
// in a single pass would fight, and Oxlint re-runs the rule after each pass until it settles.
function buildMoveFix(fixer, sourceCode, fromLine, afterLine) {
  const lineText = sourceCode.lines[fromLine - 1]
  const removeStart = sourceCode.getIndexFromLoc({ line: fromLine, column: 0 })

  // Taking the line out from between two blank lines would leave the two of them touching, so one
  // blank line goes with it and the spacing around the group it left stays as it was.
  const isAboveBlank = (sourceCode.lines[fromLine - 2] ?? "x").trim() === ""
  const isBelowBlank = (sourceCode.lines[fromLine] ?? "x").trim() === ""
  const lineAfterRemoval = isAboveBlank && isBelowBlank ? fromLine + 2 : fromLine + 1
  const removeEnd =
    lineAfterRemoval <= sourceCode.lines.length
      ? sourceCode.getIndexFromLoc({ line: lineAfterRemoval, column: 0 })
      : removeStart + lineText.length
  const anchorText = sourceCode.lines[afterLine - 1] ?? ""
  const insertAt = sourceCode.getIndexFromLoc({ line: afterLine, column: anchorText.length })

  return [fixer.removeRange([removeStart, removeEnd]), fixer.insertTextAfterRange([insertAt, insertAt], `\n${lineText}`)]
}

// The line a new declaration goes after: the nearest name ABOVE it in .env.example that is already
// declared, so the added line lands where .env.example already puts it. When nothing above it is
// declared yet, it goes directly under the `interface ProcessEnv {` line.
function findAnchorLine(missingName, exampleNames, lineByName, interfaceLine) {
  for (let index = exampleNames.indexOf(missingName) - 1; index >= 0; index--) {
    const previousLine = lineByName.get(exampleNames[index])
    if (previousLine !== undefined) return previousLine
  }
  return interfaceLine
}

// Oxlint may request a fix even during a read-only check. Only return edits for
// the linted file. A problem in .env.example should never write to it on disk.
function checkExampleGroups(context, entries, loc) {
  const firstConfig = entries.find(entry => getGroup(entry) === CONFIG_GROUP)
  if (firstConfig && firstConfig !== entries[0] && firstConfig.blanksAbove < 2) {
    context.report({
      loc,
      messageId: "missingConfigSpacing",
      data: { name: firstConfig.name, line: firstConfig.line },
    })
  }

  for (let index = 1; index < entries.length; index++) {
    const current = entries[index]
    const previous = entries[index - 1]
    const group = getGroup(current)
    const previousGroup = getGroup(previous)
    if (group.rank >= previousGroup.rank) continue
    context.report({
      loc,
      messageId: "wrongGroupOrder",
      data: { name: current.name, group: group.label, previousName: previous.name, previousGroup: previousGroup.label },
    })
    break
  }
}

module.exports = {
  "envs-order": {
    meta: {
      type: "suggestion",
      fixable: "code",
      docs: {
        description:
          "keep env.d.ts listing the same variables in the same order as .env.example, and keep .env.example " +
          "grouped site URL, then Supabase, then Redis/Upstash, then AWS, then Pusher, then notifications, " +
          "then payments, then the rest, then config, with a double blank line ahead of the config group",
      },
      schema: [],
      messages: {
        missingDeclaration:
          'Add "{{name}}: string" to ProcessEnv in the order shown in .env.example. Run `pnpm lint --fix` to add it.',
        extraDeclaration:
          'ProcessEnv declares "{{name}}" but .env.example omits it. Check whether the app still needs it.',
        wrongOrder:
          'Move "{{name}}" after "{{previousName}}" to match .env.example.',
        wrongGroupOrder:
          'In .env.example, move "{{name}}" ({{group}}) above "{{previousName}}" ({{previousGroup}}).',
        missingConfigSpacing:
          'Leave two blank lines before the first config variable "{{name}}" on line {{line}} of .env.example.',
      },
    },
    create(context) {
      const parsed = getDeclarationFile(context)
      if (!parsed) return {}
      const entries = parseExampleEntries(parsed.root)
      if (!entries) return {}
      const { sourceCode } = parsed
      const exampleNames = entries.map(entry => entry.name)

      return {
        Program() {
          const lineByName = new Map(parsed.declarations.map(declaration => [declaration.name, declaration.line]))
          const exampleNameSet = new Set(exampleNames)
          const interfaceLoc = getLineLoc(sourceCode, parsed.interfaceLine)
          const indent = parsed.declarations[0]?.indent || FALLBACK_INDENT

          checkExampleGroups(context, entries, interfaceLoc)
          for (const name of exampleNames) {
            if (lineByName.has(name)) continue

            const anchorLine = findAnchorLine(name, exampleNames, lineByName, parsed.interfaceLine)
            const anchorText = sourceCode.lines[anchorLine - 1] ?? ""
            const anchorEnd = sourceCode.getIndexFromLoc({ line: anchorLine, column: anchorText.length })

            context.report({
              loc: getLineLoc(sourceCode, anchorLine),
              messageId: "missingDeclaration",
              data: { name },
              fix: fixer => fixer.insertTextAfterRange([anchorEnd, anchorEnd], `\n${indent}${name}: string`),
            })
          }

          for (const declaration of parsed.declarations) {
            if (exampleNameSet.has(declaration.name)) continue
            context.report({
              loc: getLineLoc(sourceCode, declaration.line),
              messageId: "extraDeclaration",
              data: { name: declaration.name },
            })
          }

          // Order: compare only the names BOTH files hold. A name reported above as missing or extra
          // has no counterpart to line up with, so counting it here would push every later name one
          // slot out and point the order report at an innocent variable.
          const sharedFromExample = exampleNames.filter(name => lineByName.has(name))
          const exampleIndexByName = new Map(sharedFromExample.map((name, index) => [name, index]))
          const sharedDeclarations = parsed.declarations.filter(declaration => exampleNameSet.has(declaration.name))

          // Walking bottom-up, the smallest .env.example position still ahead of each declaration. A
          // declaration whose own position is LARGER than that sits above something .env.example puts
          // before it - so that declaration is the one to move, and the report belongs on its own
          // line. Reporting the displaced name instead put the squiggle on an innocent line: move
          // Stripe above Redis and the warning appeared on Redis, which is where it already belonged.
          const smallestAhead = new Array(sharedDeclarations.length).fill(Infinity)
          for (let index = sharedDeclarations.length - 2; index >= 0; index--) {
            const nextExampleIndex = exampleIndexByName.get(sharedDeclarations[index + 1].name)
            smallestAhead[index] = Math.min(smallestAhead[index + 1], nextExampleIndex)
          }

          let hasMoveFix = false
          for (let index = 0; index < sharedDeclarations.length; index++) {
            const declaration = sharedDeclarations[index]
            const exampleIndex = exampleIndexByName.get(declaration.name)
            if (exampleIndex <= smallestAhead[index]) continue

            const previousName = sharedFromExample[exampleIndex - 1]
            const anchorLine = lineByName.get(previousName)
            const isFixable = !hasMoveFix && anchorLine !== undefined && isMovableLine(sourceCode, declaration.line)
            if (isFixable) hasMoveFix = true

            context.report({
              loc: getLineLoc(sourceCode, declaration.line),
              messageId: "wrongOrder",
              data: { name: declaration.name, previousName },
              fix: isFixable ? fixer => buildMoveFix(fixer, sourceCode, declaration.line, anchorLine) : undefined,
            })
          }
        },
      }
    },
  },
}
