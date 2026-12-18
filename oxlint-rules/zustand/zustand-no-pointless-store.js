"use strict"

const path = require("node:path")

const { getZustandStores, isExportedStore } = require("../utils/zustandStores")
const { projectFiles } = require("../utils/zustandFiles")
const { DID_YOU_MEAN_EMOJI } = require("../utils/messages")

// A zustand store only earns its own file once 2+ DIFFERENT files actually read it - that's the
// whole reason to reach for shared state instead of useState in the first place. A store with
// exactly one real importer anywhere in the codebase never shares anything: whatever that one
// importer does with it, useState inside that same file would do identically, minus the create()
// call and the extra file.
//
// Real incident: useWindowWidth.ts (app/store/shared) was created so useScreenWidth.ts could read
// "the one true window width" - but useWindowWidth is only ever imported by useScreenWidth.ts
// itself. useScreenWidth being called from 2 components doesn't make useWindowWidth shared - it's
// still exactly 1 file touching the store directly, so useState inside useScreenWidth would have
// been identical with less indirection.
//
// 👎 Bad (useWindowWidth.ts, only importer is useScreenWidth.ts):
//                🔻🔻🔻🔻🔻🔻🔻
//   export const useWindowWidth = create<WindowWidthState>()(set => ({
//     width: 0,
//     setWidth: width => set(() => ({ width })),
//   }))
// 👍 Good: delete the store, use useState directly inside useScreenWidth.ts instead.
//                ▼
//   const [width, setWidth] = useState(0)
//
// EXCEPTION - a store holding MIN_SHARED_STATE_VALUES+ separate values is kept even with one
// importer. Sharing isn't the only reason a store earns its file: past ~5 values each with its own
// setter, the alternative is 5+ loose useState pairs in one component, and one named store reads
// better than that even when nothing else ever touches it. This is the same bar
// zustand-require-method uses to ASK a file with 5+ useState pairs to make a store - without the
// exception the two rules bounce the same code back and forth, one saying "make a store" and this
// one saying "delete it". Nikita, 2026-07-26: "only exception I think if there is 5+ useStates then
// it make sense to encapsulate it into zustand store even if this zustand store is used ONLY in
// this file."
//
// Counted as VALUES, not properties - a `setXxx` method sitting next to its own value is that same
// value's setter, not a second piece of state, so useAutoEASetup's 7 values + 7 setters counts as 7.
const MIN_SHARED_STATE_VALUES = 5

function isSetterProperty(name, valueNames) {
  const match = /^set([A-Z].*)$/.exec(name)
  if (!match) return false
  return valueNames.has(match[1][0].toLowerCase() + match[1].slice(1))
}

function countStateValues(objectLiteral) {
  const names = objectLiteral.properties
    .filter(property => property.type === "Property" && property.key.type === "Identifier")
    .map(property => property.key.name)
  const allNames = new Set(names)
  return names.filter(name => !isSetterProperty(name, allNames)).length
}

// The one value's own name when the store holds exactly one value plus its setter, else null -
// used by the single-value check to name it in the message rather than say "the value".
function onlyStateValueName(objectLiteral) {
  const names = objectLiteral.properties
    .filter(property => property.type === "Property" && property.key.type === "Identifier")
    .map(property => property.key.name)
  const allNames = new Set(names)
  const values = names.filter(name => !isSetterProperty(name, allNames))
  return values.length === 1 ? values[0] : null
}

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

function findOtherFilesMentioning(name, root, filename) {
  const pattern = new RegExp(`\\b${escapeRegex(name)}\\b`)
  const files = []
  for (const { file, content } of projectFiles(root).values()) {
    if (file !== filename && pattern.test(content)) files.push(file)
  }
  return files
}

module.exports = {
  "zustand-no-pointless-store": {
    meta: {
      type: "suggestion",
      docs: {
        description:
          "flag a zustand store whose only real importer anywhere in the codebase is a single file - nothing is actually shared, so useState would do the same job",
      },
      schema: [],
      messages: {
        soloImporterStore:
          `"{{name}}" is a zustand {{kind}}, but "{{importerBasename}}" is its only real importer anywhere in the codebase - ` +
          `nothing is shared across components. ${DID_YOU_MEAN_EMOJI}Did you mean to use useState directly inside ` +
          `"{{importerBasename}}" instead of a {{kind}}?`,
        singleValueStore:
          `"{{name}}" is a whole {{kind}} file holding one value ("{{valueName}}") and its setter, nothing else. ` +
          `${DID_YOU_MEAN_EMOJI}Did you mean to\n{{optionsList}}`,
      },
    },
    create(context) {
      const filename = context.filename
      function checkStore({ id, object, persist }) {
        if (!object || !isExportedStore(id, context.sourceCode.ast)) return
        if (countStateValues(object) >= MIN_SHARED_STATE_VALUES) return
        const name = id.name
        const kind = persist ? "store" : "state"
        const otherFiles = findOtherFilesMentioning(name, context.cwd, filename)

        if (otherFiles.length === 1) {
          context.report({
            node: id,
            messageId: "soloImporterStore",
            data: { name, importerBasename: path.basename(otherFiles[0]), kind },
          })
          return
        }

        const singleValue = onlyStateValueName(object)
        if (!singleValue) return

        const options = [
          `add a related useState pair from one of "${name}"'s real importers into this ${kind} instead ` +
            `(check each real importer for its own useState next to a "${name}()" call)`,
        ]
        if (otherFiles.length >= 1 && otherFiles.length <= 2) {
          const firstImporterBasename = path.basename(otherFiles[0])
          options.push(`delete this ${kind} and move "${singleValue}" into useState inside "${firstImporterBasename}" instead`)
        }
        options.push(`return "${singleValue}" directly from whichever hook already sets it, if no ${kind} fits`)
        options.push("leave it as-is - it's already right")
        const optionsList = options.map((option, index) => `${index + 1}. ${option}?`).join("\n")

        context.report({
          node: id,
          messageId: "singleValueStore",
          data: { name, valueName: singleValue, kind, optionsList },
        })
      }

      return {
        Program() {
          getZustandStores(context.sourceCode).forEach(checkStore)
        },
      }
    },
  },
}
