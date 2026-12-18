"use strict"

// Each half of this rule toggles independently - flip either to false to stop reporting that shape
// without touching the check itself (22.09.2026, his own ask: "create CONFIG at a top to define
// configuration of this Oxlint rule").
const CONFIG = {
  NOT_ALLOW_EXPORT_CONST_CLASSNAME: true,
  NOT_ALLOW_INLINE_CONST_CLASSNAME: true,
}

// Rule 9: NEVER const a classNames.
// Flags `const foo = "...tailwind classes..."` - exported OR local, top-level OR inside a component
// body - whose value (directly, or through a ternary of 2 such strings) looks like a className list.
// These should stay inline at the JSX className that uses them, not named (22.09.2026, his own words:
// "you don't need to create consts for classnames" / "please don't do that" - caught a local ternary
// const built for a shared accent color, same complaint as the original export-only check below).
//
// Bad:
//   export const cardClassName = "flex items-center gap-2 rounded-lg border p-4"
//   const accentClassName = isBrand ? "text-brand" : "text-success"   // inside a component body too
// Good:
//   <div className="flex items-center gap-2 rounded-lg border p-4">
//   <div className={isBrand ? "text-brand" : "text-success"}>
function looksLikeClassNameString(value) {
  if (typeof value !== "string") return false
  const trimmed = value.trim()
  if (!trimmed) return false
  // Tailwind utility tokens are always lowercase (flex, items-center, sm:flex-row) - a string
  // starting with an uppercase letter is an English sentence (e.g. "File already exists: "), not
  // a className list, even though its tokens otherwise pass the character-set check below.
  if (/^[A-Z]/.test(trimmed)) return false
  // heuristic: 2+ space-separated tokens, each token looks like a class name (letters/digits/-/:/[]/%)
  const tokens = trimmed.split(/\s+/)
  if (tokens.length < 2) return false
  if (!tokens.every(token => /^[a-zA-Z0-9\-:/[\].%!_#]+$/.test(token))) return false
  // English words (e.g. "empty emails in") pass the charset check above on letters alone - a real
  // Tailwind list almost always has at least one token with a className-specific punctuation mark
  // (items-center, bg-info/20, sm:flex), so require one before calling it a className string
  // (01.10.2026, false positive: submitSendEmailForm.tsx's toast-summary template literal)
  return tokens.some(token => /[-:/[\].%!_#]/.test(token))
}

// A className value can be a string/template literal, or a ternary picking between two className
// strings (the accent-color pattern this rule was widened for) - recurses so a nested ternary
// (isA ? "..." : isB ? "..." : "...") is still caught at every leaf.
function isClassNameValueNode(node) {
  if (!node) return false
  if (node.type === "Literal") return looksLikeClassNameString(node.value)
  if (node.type === "TemplateLiteral") return node.quasis.some(quasi => looksLikeClassNameString(quasi.value.raw))
  if (node.type === "ConditionalExpression") return isClassNameValueNode(node.consequent) && isClassNameValueNode(node.alternate)
  return false
}

module.exports = {
  "no-export-const-classname": {
    meta: {
      type: "problem",
      docs: {
        description: "disallow assigning a className string (or a ternary of them) to a const/let - exported or local",
      },
      schema: [],
      messages: {
        noExportClassName:
          "Do not export a const holding className strings - keep the value inline at the JSX className that uses it.",
        noInlineClassName:
          "Do not name a local const/let holding className strings - keep the value inline at the JSX className that uses it.",
      },
    },
    create(context) {
      // a .ts file (route.ts, a hook, a utility fn) has no JSX className to inline into at all -
      // the heuristic below then has nothing but string shape to go on, and a lowercase multi-word
      // sentence (an OAuth SCOPES string, an error message, a log-line template) matches that shape
      // by coincidence. Real cases: SCOPES = "openid profile email w_member_social" in a route.ts,
      // "no domain on selected EA." in a terminal-handlers hook - neither is a className anywhere.
      const filename = context.filename ?? context.getFilename()
      if (!filename.endsWith(".tsx")) return {}

      return {
        VariableDeclarator(node) {
          if (!node.init) return
          if (!isClassNameValueNode(node.init)) return

          const isExported =
            node.parent?.type === "VariableDeclaration" && node.parent.parent?.type === "ExportNamedDeclaration"

          if (isExported) {
            if (CONFIG.NOT_ALLOW_EXPORT_CONST_CLASSNAME) context.report({ node, messageId: "noExportClassName" })
            return
          }
          if (CONFIG.NOT_ALLOW_INLINE_CONST_CLASSNAME) context.report({ node, messageId: "noInlineClassName" })
        },
      }
    },
  },
}
