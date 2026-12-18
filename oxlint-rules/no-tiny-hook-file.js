"use strict"

const { basename, extname } = require("node:path")
const { getCustomHook, isFunction } = require("./utils/componentFunctions")

const MIN_BODY_LINES = 7

// Inline a short hook when it only has one caller. Keep the hook when unrelated
// callers share it and explain why above its declaration with a scoped comment.
// `// oxlint-disable-next-line local-rules/no-tiny-hook-file -- <reason>`
//
// Bad (useToggle.ts, only ever called from one place):
//   export function useToggle(initial: boolean) {
//     const [value, setValue] = useState(initial)
//     return { value, toggle: () => setValue(v => !v) }
//   }
// Prefer the hook matching the file when another helper is declared first.
function findHook(program, filename, expectedName) {
  let firstHook
  for (const statement of program.body) {
    const declaration = statement.declaration ?? statement
    const candidates = declaration.type === "VariableDeclaration"
      ? declaration.declarations.map(variable => variable.init)
      : [declaration]
    for (const fn of candidates) {
      if (!isFunction(fn)) continue
      const hook = getCustomHook(fn, filename)
      if (!hook) continue
      const result = { node: hook.node, body: fn.body }
      if (hook.name === expectedName) return result
      firstHook ??= result
    }
  }
  return firstHook
}

module.exports = {
  "no-tiny-hook-file": {
    meta: {
      type: "suggestion",
      docs: {
        description: "Flag standalone hooks with fewer than seven lines of code.",
      },
      schema: [],
      messages: {
        tinyHookFile:
          'This hook has {{lineCount}} {{unit}} of code (under {{threshold}}). Inline it at the call site unless unrelated callers share it.{{effectHint}}',
      },
    },
    create(context) {
      const { filename, sourceCode } = context
      const name = basename(filename, extname(filename))
      // Handler hooks keep event logic out of components even when the handler is short.
      if (!/\.tsx?$/.test(filename) || !/^use[A-Z]/.test(name) || /Handlers$/.test(name)) return {}

      return {
        Program(node) {
          const hook = findHook(node, filename, name)
          if (!hook) return

          // Tokens exclude comments and still count code written on the same line as a brace.
          const tokens = sourceCode.getTokens(hook.body)
          const code = hook.body.type === "BlockStatement" ? tokens.slice(1, -1) : tokens
          const lineCount = new Set(code.map(token => token.loc.start.line)).size
          if (!lineCount || lineCount >= MIN_BODY_LINES) return

          const hasUseEffect = code.some((token, i) => token.value === "useEffect" && code[i + 1]?.value === "(")
          const effectHint = hasUseEffect
            ? " If useEffect responds to a user action, consider running that logic in the event handler."
            : ""
          context.report({
            node: hook.node,
            messageId: "tinyHookFile",
            data: { lineCount, unit: lineCount === 1 ? "line" : "lines", threshold: MIN_BODY_LINES, effectHint },
          })
        },
      }
    },
  },
}
