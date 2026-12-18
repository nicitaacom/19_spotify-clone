"use strict"

const path = require("node:path")

const { getZustandStores, isExportedStore } = require("../utils/zustandStores")

// Every zustand store in this codebase is one store per file, and the file is named after the hook
// it exports - so `import { useGSMStore } from "@dialer/store/useGSMStore"` reads as one name, not
// two. A shortened export (useGSMStore.ts exporting useGSM) makes the import line say one thing and
// the path say another, and nothing catches it: the file keeps its long name forever while every
// importer writes the short one.
//
// No fixer here on purpose - renaming the export rewrites every importing file, and renaming the
// file is the right answer whenever the export is the correctly-named hook (warmUp.ts exporting
// useWarmUp). A one-file fixer would only break the build. So use F2 in vscode to rename
//
// 👎 Bad:
//   // file: useGSMStore.ts
//                     🔻🔻🔻🔻🔻
//   export const useGSM = create<GSMStore>()(persist(gsmStore, { name: "gsmStore" }))
// 👍 Good:
//   // file: useGSMStore.ts
//                     ▼▼▼▼▼▼▼▼▼▼
//   export const useGSMStore = create<GSMStore>()(persist(gsmStore, { name: "gsmStore" }))

module.exports = {
  "zustand-store-export-matches-filename": {
    meta: {
      type: "suggestion",
      docs: {
        description: "require a zustand store's exported hook name to match its own filename exactly",
      },
      schema: [],
      messages: {
        exportNameMismatch:
          'this store is exported as "{{storeName}}" but its file is "{{fileName}}{{extension}}" - importers then write "{{storeName}}" while the path says "{{fileName}}". Rename the export to "{{fileName}}", or rename the file to "{{storeName}}{{extension}}" when the export is the correctly named hook.',
      },
    },
    create(context) {
      const filename = context.filename
      const extension = path.extname(filename)
      const fileName = path.basename(filename, extension)
      // Virtual files and index files need no matching hook name.
      if (!extension || fileName.startsWith("<") || fileName === "index") return {}

      return {
        Program(program) {
          for (const { id } of getZustandStores(context.sourceCode)) {
            if (!isExportedStore(id, program) || id.name === fileName) continue
            context.report({
              node: id,
              messageId: "exportNameMismatch",
              data: { storeName: id.name, fileName, extension },
            })
          }
        },
      }
    },
  },
}
