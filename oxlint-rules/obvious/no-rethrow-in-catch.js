"use strict"

// Rethrowing a NEW Error reconstructed from the caught error's own message discards the original
// stack trace and adds no new information - the catch block might as well not exist (let it
// propagate naturally), or it should actually handle the error (log it and stop, or rethrow the
// ORIGINAL error object unchanged with a bare `throw error`).
//
// Bad:
//   } catch (error) {
//     const errorMessage = error instanceof Error ? error.message : String(error)
//     console.error("createProductFn error:", errorMessage)
//     throw new Error(errorMessage)
//   }
// Good:
//   } catch (error) {
//     console.error("createProductFn error:", error)
//   }
// Good (genuinely needs to propagate, unchanged):
//   } catch (error) {
//     console.error("createProductFn error:", error)
//     throw error
//   }

// A statement before the final throw is allowed to derive a value from the error (a variable
// declaration) or log it (console.*) - anything else (a retry, branching, a different recovery
// action) means this catch block does real work, not just a pointless rewrap, so it's left alone.
function isBenignPrecedingStatement(statement) {
  if (statement.type === "VariableDeclaration") return true
  if (statement.type === "ExpressionStatement") {
    const expression = statement.expression
    if (
      expression.type === "CallExpression" &&
      expression.callee.type === "MemberExpression" &&
      expression.callee.object.type === "Identifier" &&
      expression.callee.object.name === "console"
    ) {
      return true
    }
  }
  return false
}

// Best-effort: does this argument's text (or, for a bare identifier, the initializer it was
// declared with earlier in the same catch block) reference the catch param by name? Text-only
// heuristic, matching the rigor of this codebase's other rules (e.g. no-vague-ctx-idx-names) rather than
// full type flow.
function referencesCatchParam(argumentNode, paramName, precedingStatements, sourceCode) {
  const paramNameRegex = new RegExp(`\\b${paramName}\\b`)

  if (argumentNode.type === "Identifier" && argumentNode.name !== paramName) {
    const declarator = precedingStatements
      .filter(statement => statement.type === "VariableDeclaration")
      .flatMap(statement => statement.declarations)
      .find(declaration => declaration.id.type === "Identifier" && declaration.id.name === argumentNode.name)
    if (declarator && declarator.init) return paramNameRegex.test(sourceCode.getText(declarator.init))
  }

  return paramNameRegex.test(sourceCode.getText(argumentNode))
}

module.exports = {
  "no-rethrow-in-catch": {
    meta: {
      type: "suggestion",
      docs: {
        description: "disallow rethrowing a new Error reconstructed from the caught error's own message",
      },
      schema: [],
      messages: {
        noRethrowInCatch:
          "Avoid throwing a new Error built from the caught error's own message - it discards the original stack trace and adds nothing. Either drop the try/catch and let it propagate, log it without rethrowing, or `throw {{paramName}}` to rethrow the original unchanged.",
      },
    },
    create(context) {
      const sourceCode = context.sourceCode ?? context.getSourceCode()

      return {
        CatchClause(node) {
          if (!node.param || node.param.type !== "Identifier") return
          const paramName = node.param.name

          const statements = node.body.body
          if (statements.length === 0) return

          const lastStatement = statements[statements.length - 1]
          if (lastStatement.type !== "ThrowStatement") return

          const thrown = lastStatement.argument
          if (!thrown || thrown.type !== "NewExpression" || thrown.arguments.length === 0) return

          const precedingStatements = statements.slice(0, -1)
          if (!precedingStatements.every(isBenignPrecedingStatement)) return

          const isDerivedFromParam = thrown.arguments.some(argument =>
            referencesCatchParam(argument, paramName, precedingStatements, sourceCode),
          )
          if (!isDerivedFromParam) return

          context.report({ node: lastStatement, messageId: "noRethrowInCatch", data: { paramName } })
        },
      }
    },
  },
}
