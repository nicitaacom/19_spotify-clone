"use strict"

const path = require("node:path")

const { getZustandStores } = require("../utils/zustandStores")

// Check actual store creation so ordinary hooks that read a store can stay in hooks/.
//
// 👎 Bad (hooks/useAccountModal.ts - a store defined inside a hooks/ folder):
//        🔻🔻🔻🔻🔻
//   // file: hooks/useAccountModal.ts
//   export const useAccountModal = create<TAccountModal>()((set, get) => ({ ... }))
// 👍 Good (store/useAccountModal.ts):
//        ▼▼▼▼▼
//   // file: store/useAccountModal.ts
//   export const useAccountModal = create<TAccountModal>()((set, get) => ({ ... }))
module.exports = {
  "zustand-no-in-hooks-folder": {
    meta: {
      type: "suggestion",
      docs: {
        description:
          'disallow a zustand store (create(...)) defined inside a "hooks/" folder - it belongs in a neighboring "store/" folder instead',
      },
      schema: [],
      messages: {
        zustandInHooksFolder:
          'This file defines a zustand store (create(...)) but sits in a "hooks/" folder - move it to a neighboring "store/" folder instead (e.g. "../store/{{basename}}").',
      },
    },
    create(context) {
      const filename = context.filename
      if (path.basename(path.dirname(filename)) !== "hooks") return {}

      return {
        Program() {
          const [store] = getZustandStores(context.sourceCode)
          if (!store) return
          const basename = path.basename(filename)
          context.report({
            node: store.id ?? store.call.callee,
            messageId: "zustandInHooksFolder",
            data: { basename },
          })
        },
      }
    },
  },
}
