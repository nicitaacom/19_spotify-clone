"use strict"

const { getStoreHooks } = require("../utils/zustandFiles")

// A field taken straight off a zustand hook - useStore().field, useStore()?.field - hides which store
// fields a component uses: the read happens in the middle of an expression, and the shape differs from
// every other store line in the file. Destructure the fields a component uses.
//   .tsx components: const { value, action } = useStore()
//   .ts (non-component) files: const { value, action } = useStore.getState()
// zustand-no-selector already warns on the callback shape useStore(state => state.value); this rule is
// the other way around the same pattern. Store hook detection is shared with it (utils/zustandFiles.js).
//
// A store METHOD taken off the hook (useAccountsStore().getSelectedGEA()) is the same shape - destructure
// the method, then use it. A hook that is not a store (useSearchParams().get(...)) stays quiet, and so
// does useStore()[key] (nothing to destructure by name).
//
// 👎 Bad (a field taken off the hook):
//                      🔻🔻🔻🔻🔻🔻
//   const isAccountModalOpen = useAccountModal().isOpen
// 👎 Bad (a method taken off the hook):
//   const selectedGEA = useAccountsStore().getSelectedGEA()
// 👍 Good (the name changes when 2 stores give the same field):
//   const { isOpen: isAccountModalOpen } = useAccountModal()
//   const { getSelectedGEA } = useAccountsStore()
//   const selectedGEA = getSelectedGEA()

module.exports = {
  "zustand-destructure": {
    meta: {
      type: "suggestion",
      docs: {
        description:
          "disallow taking a field off a zustand hook (useStore().field) - destructure it: const { field } = useStore()",
      },
      schema: [],
      messages: {
        readFieldOffHook:
          '"{{hook}}().{{field}}" reads a field straight off the zustand hook - destructure it: "const { {{field}} } = {{hook}}()" (when another store gives the same name, rename on the way: "const { {{field}}: other{{field}} } = {{hook}}()").',
      },
    },
    create(context) {
      const storeHookImports = getStoreHooks(context)
      return {
        MemberExpression(node) {
          if (node.computed || node.property.type !== "Identifier") return
          const hookCall = node.object
          if (hookCall.type !== "CallExpression" || hookCall.callee.type !== "Identifier") return
          if (hookCall.arguments.length > 0 || !storeHookImports.has(hookCall.callee.name)) return

          context.report({
            node,
            messageId: "readFieldOffHook",
            data: { hook: hookCall.callee.name, field: node.property.name },
          })
        },
      }
    },
  },
}
