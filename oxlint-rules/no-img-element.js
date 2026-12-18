"use strict"

const path = require("node:path")

module.exports = {
  "no-img-element": {
    meta: {
      type: "suggestion",
      schema: [],
      messages: { image: "Use Image from next/image or a custom image loader to optimize page loading and bandwidth." },
    },
    create(context) {
      const file = path.relative(context.cwd, context.filename).split(path.sep).join("/")
      if (/^(?:src\/)?app\/(?:.*\/)?(?:opengraph-image|twitter-image|icon)\.\w+$/.test(file)) return {}
      return {
        JSXOpeningElement(node) {
          if (node.name.name !== "img" || !node.attributes.length) return
          if (node.parent.parent?.openingElement?.name.name === "picture") return
          context.report({ node, messageId: "image" })
        },
      }
    },
  },
}
