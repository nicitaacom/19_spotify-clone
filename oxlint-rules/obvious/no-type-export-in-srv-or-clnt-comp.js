"use strict"

const { isComponentFile } = require("../utils/isComponentFile")

// Rule 7: type files - never export a type/interface from a component, a server action file, or a
// zustand store file. Types belong in their own dedicated file (e.g. TMyType.ts), not alongside
// component/action/store logic. Detected by filename/content convention: a component file is
// PascalCase and default-exports JSX (.tsx), an action file matches *Action.ts / lives under an
// "actions" directory / has "use server", a store file calls zustand's create() (directly or via
// `import { create } from "zustand"`).
//
// Bad (PlanTab.tsx):
//   export interface PlanTabState { subscription: Subscription }
// Good:
//   move `PlanTabState` to its own TPlanTabState.ts file
//
// Bad (useTicketsStore.ts, which also calls create()):
//   export interface TicketsState { tickets: Ticket[] }
// Good:
//   move `TicketsState` to its own type.ts file - importing a type from a file that calls
//   zustand's create() pulls the whole store into the server bundle if a server action imports it

function isActionFile(filename, sourceCode) {
  const basename = filename.split("/").pop()
  if (/Action\.ts$/.test(basename)) return true
  if (/\/actions\//.test(filename)) return true
  if (/^\s*["']use server["']/.test(sourceCode.getText())) return true
  return false
}

function isStoreFile(sourceCode) {
  const text = sourceCode.getText()
  return /from\s+["']zustand["']/.test(text) && /\bcreate(<[^>]*>)?\s*\(/.test(text)
}

module.exports = {
  "no-type-export-in-srv-or-clnt-comp": {
    meta: {
      type: "problem",
      docs: {
        description: "disallow exporting a type/interface from a component, server action, or zustand store file",
      },
      schema: [],
      messages: {
        typeInWrongFile:
          'Move "{{name}}" to its own type file (e.g. {{name}}.ts) instead of exporting it from this {{kind}} file.',
        typeInStoreFile:
          'Move "{{name}}" to a separate type.ts file instead of exporting it from this store file - importing a type from a file that calls zustand\'s create() pulls the whole store into the server bundle if a server action imports the type.',
      },
    },
    create(context) {
      const filename = context.filename ?? context.getFilename()

      return {
        Program(node) {
          const sourceCode = context.sourceCode ?? context.getSourceCode()
          const isComponent = isComponentFile(filename, sourceCode)
          const isAction = isActionFile(filename, sourceCode)
          const isStore = !isComponent && !isAction && isStoreFile(sourceCode)
          if (!isComponent && !isAction && !isStore) return

          const kind = isComponent ? "component" : isAction ? "server action" : "store"

          for (const statement of node.body) {
            if (statement.type !== "ExportNamedDeclaration" || !statement.declaration) continue
            if (
              statement.declaration.type === "TSTypeAliasDeclaration" ||
              statement.declaration.type === "TSInterfaceDeclaration"
            ) {
              // a component's own Props type is expected to live alongside it - that's the
              // established convention here, not a violation
              if (isComponent && /Props$/.test(statement.declaration.id.name)) continue

              context.report({
                node: statement.declaration,
                messageId: isStore ? "typeInStoreFile" : "typeInWrongFile",
                data: { name: statement.declaration.id.name, kind },
              })
            }
          }
        },
      }
    },
  },
}
