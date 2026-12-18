"use strict"

// A JSX attribute whose value is a JSXExpressionContainer wrapping a static string (a string
// Literal, or a TemplateLiteral with zero `${}` interpolations) gains nothing from the curly
// braces add - {} exists to embed a real JS expression, not to re-wrap a fixed string. Same idea
// one level deeper for `twMerge(...)` (the only className-merge helper this project uses, see
// tailwind-merge in package.json): merging is only useful across more than one class source
// (conditionals, other props) - a lone static string passed to it has nothing to merge with, so
// the call itself is dropped along with the {}.
// Bad:   className={`flex flex-col mobile:flex`}
// Bad:   className={"flex flex-col mobile:flex"}
// Bad:   className={twMerge("relative w-full h-full overflow-hidden")}
// Good:  className="flex flex-col mobile:flex"
// Good:  className="relative w-full h-full overflow-hidden"
function getStaticStringValue(expression) {
  if (expression.type === "Literal" && typeof expression.value === "string") return expression.value
  if (expression.type === "TemplateLiteral" && expression.expressions.length === 0) return expression.quasis[0].value.cooked
  if (
    expression.type === "CallExpression" &&
    expression.callee.type === "Identifier" &&
    expression.callee.name === "twMerge" &&
    expression.arguments.length === 1
  ) {
    return getStaticStringValue(expression.arguments[0])
  }
  return null
}

// JSX attribute strings run no escape processing at all (unlike a JS string/template literal) -
// the text between the quote characters becomes the value verbatim, character for character,
// including a literal backslash or an embedded real newline. The only actual constraint is the
// quote character itself: pick whichever one (`"`/`'`) the value doesn't already contain, so the
// rewrite never needs its own escaping. Return null (skip the fix, still report) when the value
// contains both, since neither quote character is safe to wrap it in.
function pickQuote(value) {
  if (!value.includes('"')) return '"'
  if (!value.includes("'")) return "'"
  return null
}

module.exports = {
  "prefer-jsx-string-attribute": {
    meta: {
      type: "suggestion",
      fixable: "code",
      docs: {
        description:
          "require a JSX string attribute instead of a static string/template literal (optionally wrapped in a lone twMerge(...) call) wrapped in {}",
      },
      schema: [],
      messages: {
        preferStringAttribute:
          'Write {{attrName}}="..." instead of wrapping a static string in curly braces - curly braces (and twMerge) are only needed for a real expression or more than one class source to merge.',
      },
    },
    create(context) {
      const sourceCode = context.sourceCode ?? context.getSourceCode()

      return {
        JSXAttribute(node) {
          if (!node.value || node.value.type !== "JSXExpressionContainer") return
          const value = getStaticStringValue(node.value.expression)
          if (value === null) return

          context.report({
            node: node.value,
            messageId: "preferStringAttribute",
            data: { attrName: sourceCode.getText(node.name) },
            fix(fixer) {
              const quote = pickQuote(value)
              if (quote === null) return null
              return fixer.replaceText(node.value, `${quote}${value}${quote}`)
            },
          })
        },
      }
    },
  },
}
