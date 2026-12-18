"use strict"

function lineLoc(sourceCode, line) {
  const lineText = sourceCode.lines[line - 1] ?? ""
  return { start: { line, column: 0 }, end: { line, column: lineText.length } }
}

function findMainExportDeclaration(programNode, basenameNoExt) {
  const nameMatches = name => name === basenameNoExt || name === `I${basenameNoExt}` || name === `T${basenameNoExt}`

  for (const statement of programNode.body) {
    if (statement.type === "ExportDefaultDeclaration") return { statement, declaration: statement.declaration }
  }

  const exportedDecls = programNode.body.filter(
    statement => statement.type === "ExportNamedDeclaration" && statement.declaration,
  )

  for (const statement of exportedDecls) {
    const decl = statement.declaration
    const matches =
      (["FunctionDeclaration", "ClassDeclaration", "TSInterfaceDeclaration", "TSTypeAliasDeclaration"].includes(decl.type) &&
        nameMatches(decl.id?.name)) ||
      (decl.type === "VariableDeclaration" &&
        decl.declarations.some(declarator => declarator.id.type === "Identifier" && nameMatches(declarator.id.name)))
    if (!matches) continue
    return { statement, declaration: decl }
  }

  if (exportedDecls.length === 1) return { statement: exportedDecls[0], declaration: exportedDecls[0].declaration }

  return null
}

function getMainExportLineLoc(programNode, sourceCode, basenameNoExt) {
  const found = findMainExportDeclaration(programNode, basenameNoExt)
  return lineLoc(sourceCode, found ? found.statement.loc.start.line : 1)
}

module.exports = { getMainExportLineLoc }
