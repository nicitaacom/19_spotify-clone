"use strict"

const { transformSync } = require("@babel/core")
const { default: compiler, LintRules, LintRulePreset } = require("babel-plugin-react-compiler")
const { isFunction } = require("./utils/componentFunctions")

// Each enabled rule gets a visitor. Share one compiler pass per parsed file, including
// in the editor where the same filename can have new contents on every lint.
const diagnostics = new WeakMap()
const reactName = /^(?:[A-Z]|use[A-Z0-9])/

function mayContainReact(statement) {
  const node = statement.declaration ?? statement
  if (statement.type === "ExportDefaultDeclaration" && isFunction(node) && !node.id) return true
  if (node.type === "FunctionDeclaration") return reactName.test(node.id?.name)
  return node.type === "VariableDeclaration" && node.declarations.some(
    declaration => reactName.test(declaration.id.name) && isFunction(declaration.init),
  )
}

function analyze(program, context) {
  const settings = context.options[0]
  if (!settings && diagnostics.has(program)) return diagnostics.get(program)
  const results = []
  if (!settings) diagnostics.set(program, results)
  if (!program.body.some(mayContainReact)) return results

  const options = {
    ...settings,
    outputMode: "lint",
    flowSuppressions: false,
    environment: {
      validateNoSetStateInEffects: true,
      validateNoJSXInTryStatements: true,
      validateNoImpureFunctionsInRender: true,
      validateStaticComponents: true,
      validateNoFreezingKnownMutableFunctions: true,
      validateNoCapitalizedCalls: [],
      validateNoDerivedComputationsInEffects: true,
    },
    logger: {
      logEvent(_, event) {
        if (event.kind !== "CompileError") return
        const { detail } = event
        const loc = detail.primaryLocation()
        if (loc?.start) results.push({ category: detail.category, loc, message: detail.reason })
      },
    },
  }
  // In .ts files, <Type>value is a type assertion. Only enable JSX where it is valid.
  const plugins = ["decorators-legacy"]
  if (/\.[cm]?tsx?$/.test(context.filename)) plugins.push("typescript")
  if (!/\.[cm]?ts$/.test(context.filename)) plugins.push("jsx")
  transformSync(context.sourceCode.text, {
    filename: context.filename,
    configFile: false,
    babelrc: false,
    code: false,
    sourceType: "unambiguous",
    parserOpts: { plugins },
    plugins: [[compiler, options]],
  })
  return results
}

const rules = {}
for (const { name, category, description, preset } of LintRules) {
  if (preset !== LintRulePreset.Recommended) continue
  rules[name] = {
    meta: { type: "problem", docs: { description }, schema: [{ type: "object" }] },
    create(context) {
      return {
        Program(program) {
          let results
          try {
            results = analyze(program, context)
          } catch (error) {
            if (!context.options.length) throw error
            context.report({ loc: { line: 1, column: 0 }, message: error.message })
            return
          }
          for (const diagnostic of results) {
            if (diagnostic.category === category) {
              context.report({ loc: diagnostic.loc, message: diagnostic.message })
            }
          }
        },
      }
    },
  }
}

module.exports = { meta: { name: "react-compiler" }, rules }
