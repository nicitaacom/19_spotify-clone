"use strict"

// setCookie(name, "") relies on the reader knowing an empty value clears the cookie - delCookie(name)
// says that directly and matches the getCookie/setCookie/delCookie CSR+SSR split already in app/utils.
//
// Bad:
//   setCookie("pendingSessionBump", "")
// Good:
//   delCookie("pendingSessionBump")

function isEmptyStringLiteral(node) {
  return node.type === "Literal" && node.value === ""
}

// setCookie's own import tells us which delCookie to pull in - "./setCookieCSR" sits next to
// "./delCookieCSR", "@/utils/setCookieSSR" next to "@/utils/delCookieSSR".
function toDelCookieImportSource(setCookieImportSource) {
  if (!setCookieImportSource.includes("setCookie")) return null
  return setCookieImportSource.replace("setCookie", "delCookie")
}

module.exports = {
  "no-empty-set-cookie": {
    meta: {
      type: "problem",
      docs: {
        description: "disallow setCookie(name, \"\") - use delCookie(name) instead",
      },
      fixable: "code",
      schema: [],
      messages: {
        noEmptySetCookie: 'Use delCookie("{{name}}") instead of setCookie("{{name}}", "") with matching cookie options to clear a cookie.',
      },
    },
    create(context) {
      const sourceCode = context.sourceCode ?? context.getSourceCode()

      const program = sourceCode.ast
      const setCookieImport = program.body.find(
        statement =>
          statement.type === "ImportDeclaration" &&
          statement.specifiers.some(
            specifier => specifier.type === "ImportSpecifier" && specifier.imported.name === "setCookie",
          ),
      )

      return {
        "CallExpression[callee.name='setCookie']"(node) {
          const [nameArg, valueArg] = node.arguments
          if (!nameArg || !valueArg) return
          if (!isEmptyStringLiteral(valueArg)) return

          context.report({
            node,
            messageId: "noEmptySetCookie",
            data: { name: nameArg.type === "Literal" ? String(nameArg.value) : "..." },
            fix: node.arguments.length === 2 && setCookieImport ? fixer => {
              const delCookieSource = toDelCookieImportSource(setCookieImport.source.value)
              if (!delCookieSource) return null

              const fixes = [fixer.replaceText(node, `delCookie(${sourceCode.getText(nameArg)})`)]

              const hasDelCookieImport = program.body.some(
                statement =>
                  statement.type === "ImportDeclaration" &&
                  statement.source.value === delCookieSource &&
                  statement.specifiers.some(
                    specifier => specifier.type === "ImportSpecifier" && specifier.imported.name === "delCookie",
                  ),
              )
              if (!hasDelCookieImport) {
                fixes.push(fixer.insertTextAfter(setCookieImport, `\nimport { delCookie } from "${delCookieSource}"`))
              }

              return fixes
            } : undefined,
          })
        },
      }
    },
  },
}
