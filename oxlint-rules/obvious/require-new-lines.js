"use strict"

function isSection(statement) {
  if (["ExportNamedDeclaration", "ExportDefaultDeclaration"].includes(statement.type))
    return statement.declaration ? isSection(statement.declaration) : false
  if (statement.loc.start.line === statement.loc.end.line) return false
  if (statement.type === "ExpressionStatement") return statement.expression.type === "CallExpression"
  if (statement.type === "VariableDeclaration")
    return statement.declarations.some(declaration => ["ArrowFunctionExpression", "FunctionExpression", "ArrayExpression", "ObjectExpression"].includes(declaration.init?.type))
  return /^(?:IfStatement|ForStatement|ForInStatement|ForOfStatement|WhileStatement|DoWhileStatement|TryStatement|SwitchStatement|FunctionDeclaration)$/.test(statement.type)
}

module.exports = {
  "require-new-lines": {
    meta: {
      type: "layout",
      fixable: "whitespace",
      docs: { description: "Separate multi-line sections and expand records in multi-line lists" },
      schema: [],
      messages: {
        section: "Separate this section from the preceding statement with a blank line.",
        statements: "Put each statement on its own line.",
        block: "Put the statements in this block on their own lines.",
        record: "Put the properties of each list item on separate lines.",
      },
    },
    create(context) {
      const source = context.sourceCode

      function separateSections(node) {
        const statements = node.body
        if (node.type === "BlockStatement" && statements.length > 1) {
          const open = source.getFirstToken(node)
          const close = source.getLastToken(node)
          const indent = source.lines[node.loc.start.line - 1].match(/^\s*/)[0]
          const first = statements[0]
          const last = statements.at(-1)

          for (const [before, after, space] of [[open, first, `${indent}  `], [last, close, indent]]) {
            if (before.loc.end.line !== after.loc.start.line) continue
            const between = source.text.slice(before.range[1], after.range[0])
            context.report({
              node: after,
              loc: after === close ? close.loc : source.getFirstToken(after).loc,
              messageId: "block",
              fix: /^\s*$/.test(between) ? fixer => fixer.replaceTextRange([before.range[1], after.range[0]], `\n${space}`) : null,
            })
          }
        }

        for (let index = 1; index < statements.length; index++) {
          const previous = statements[index - 1]
          const current = statements[index]
          if (current.loc.start.line === previous.loc.end.line) {
            const between = source.text.slice(previous.range[1], current.range[0])
            const indent = source.lines[previous.loc.start.line - 1].match(/^\s*/)[0] +
              (node.type === "BlockStatement" && previous.loc.start.line === node.loc.start.line ? "  " : "")
            context.report({
              node: current,
              loc: source.getFirstToken(current).loc,
              messageId: "statements",
              fix: /^\s*$/.test(between) ? fixer => fixer.replaceTextRange([previous.range[1], current.range[0]], `\n${indent}`) : null,
            })
            continue
          }

          if ((isSection(previous) || isSection(current)) && current.loc.start.line - previous.loc.end.line < 2) {
            const between = source.text.slice(previous.range[1], current.range[0])
            const indent = source.lines[previous.loc.start.line - 1].match(/^\s*/)[0]
            // `setIsOpen(true) // a reason` - the blank line goes under the trailing comment, the comment stays on its line
            const lineEnd = between.indexOf("\n")
            const isTrailingCommentOnly = lineEnd !== -1 &&
              /^[ \t]*(?:\/\/.*|\/\*.*\*\/[ \t]*)?$/.test(between.slice(0, lineEnd)) && /^\s*$/.test(between.slice(lineEnd))
            context.report({
              node: current,
              loc: source.getFirstToken(current).loc,
              messageId: "section",
              fix: isTrailingCommentOnly ? fixer => fixer.replaceTextRange([previous.range[1] + lineEnd, current.range[0]], `\n\n${indent}`) : null,
            })
          }
        }
      }

      return {
        Program: separateSections,
        BlockStatement: separateSections,
        ArrayExpression(node) {
          if (node.loc.start.line === node.loc.end.line) return
          for (const element of node.elements) {
            if (element?.type !== "ObjectExpression" || element.properties.length < 2) continue
            const properties = element.properties
            if (properties.some((property, index) => index > 0 && property.loc.start.line === properties[index - 1].loc.end.line)) {
              const open = source.getFirstToken(element)
              const close = source.getLastToken(element)
              const line = source.lines[element.loc.start.line - 1]
              const indent = line.match(/^\s*/)[0]
              const pieces = [[open.range[1], properties[0].range[0], "", `\n${indent}  `]]
              for (let index = 1; index < properties.length; index++)
                pieces.push([properties[index - 1].range[1], properties[index].range[0], ",", `,\n${indent}  `])
              const last = properties.at(-1)
              const ending = source.text.slice(last.range[1], close.range[0])
              pieces.push([last.range[1], close.range[0], ending.trim(), `${ending.trim()}\n${indent}`])
              const safe = /^,?$/.test(ending.trim()) &&
                pieces.every(([start, end, punctuation]) => source.text.slice(start, end).trim() === punctuation)
              context.report({
                node: element,
                loc: source.getFirstToken(element).loc,
                messageId: "record",
                fix: safe ? fixer => pieces.map(([start, end, , replacement]) => fixer.replaceTextRange([start, end], replacement)) : null,
              })
            }
          }
        },
      }
    },
  },
}
