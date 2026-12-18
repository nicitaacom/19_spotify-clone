"use strict"

const { basename } = require("node:path")
const { getZustandStores } = require("../utils/zustandStores")

module.exports = {
  "zustand-file-starts-with-use": {
    meta: {
      type: "suggestion",
      docs: { description: "Define Zustand stores in useName.ts files, including stores created inside functions." },
      schema: [],
      messages: {
        storeFilename:
          'This Zustand store is defined in "{{filename}}". Move the definition to a .ts file starting with use and a capital letter, such as useSongs.ts.',
      },
    },
    create(context) {
      const filename = basename(context.filename)
      if (!/\.tsx?$/.test(filename) || /^use[A-Z].*\.ts$/.test(filename)) return {}

      return {
        Program() {
          const [store] = getZustandStores(context.sourceCode)
          if (!store) return

          // In createStore<State>()(creator), underline just the factory name.
          const { callee } = store.call
          context.report({
            node: callee.type === "CallExpression" ? callee.callee : callee,
            messageId: "storeFilename",
            data: { filename },
          })
        },
      }
    },
  },
}
