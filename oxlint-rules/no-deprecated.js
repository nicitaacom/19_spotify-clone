"use strict"

const modules = new Map([
  ["react", "React"], ["react-dom", "ReactDOM"], ["react-dom/server", "ReactDOMServer"],
  ["react-addons-perf", "ReactPerf"],
])

// React 19 projects can still import these names from older packages or call them on globals.
const deprecated = new Set([
  "React.renderComponent", "React.renderComponentToString", "React.renderComponentToStaticMarkup",
  "React.isValidComponent", "React.isValidClass", "React.PropTypes.component", "React.PropTypes.renderable",
  "React.addons.classSet", "React.addons.cloneWithProps", "React.addons.LinkedStateMixin", "React.addons.TestUtils",
  "React.render", "React.unmountComponentAtNode", "React.findDOMNode", "React.renderToString",
  "React.renderToStaticMarkup", "React.createClass", "React.PropTypes", "React.DOM",
  "ReactDOM.render", "ReactDOM.hydrate", "ReactDOM.unmountComponentAtNode", "ReactDOMServer.renderToNodeStream",
  "ReactPerf.printDOM", "Perf.printDOM", "ReactPerf.getMeasurementsSummaryMap", "Perf.getMeasurementsSummaryMap",
  "this.transferPropsTo", "componentWillMount", "componentWillReceiveProps", "componentWillUpdate",
])

module.exports = {
  "no-deprecated": {
    meta: {
      type: "problem",
      schema: [],
      messages: { deprecated: "{{api}} is deprecated in React." },
    },
    create(context) {
      function check(node, api) {
        if (deprecated.has(api)) context.report({ node, messageId: "deprecated", data: { api } })
      }
      function checkClass(node) {
        const base = node.superClass
        if (!base || !["Component", "PureComponent"].includes(base.name ?? base.property?.name)) return
        if (base.object && base.object.name !== "React") return
        for (const member of node.body.body) {
          if (member.key) check(member.key, member.key.name ?? member.key.value)
        }
      }
      return {
        ClassDeclaration: checkClass,
        ClassExpression: checkClass,
        MemberExpression(node) {
          check(node, context.sourceCode.getText(node))
        },
        ImportDeclaration(node) {
          const owner = modules.get(node.source.value)
          if (!owner) return
          for (const specifier of node.specifiers) {
            if (specifier.imported) check(specifier, `${owner}.${specifier.imported.name}`)
          }
        },
        VariableDeclarator({ id, init }) {
          if (id.type !== "ObjectPattern" || !init) return
          const owner = init.callee?.name === "require" ? modules.get(init.arguments[0]?.value) : init.name
          if (!owner) return
          for (const property of id.properties) {
            if (property.key) check(property, `${owner}.${property.key.name}`)
          }
        },
      }
    },
  },
}
