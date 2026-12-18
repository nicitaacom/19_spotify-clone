"use strict"

const { lstatSync } = require("node:fs")
const { dirname, join, resolve } = require("node:path")

function isDirectory(path) {
  return lstatSync(path, { throwIfNoEntry: false })?.isDirectory() === true
}

module.exports = {
  "no-pointless-folder": {
    meta: {
      type: "suggestion",
      docs: { description: "Keep one test directory at the project root" },
      schema: [],
      messages: { duplicateTests: 'Move the contents of "test/" into "tests/" and remove the empty folder.' },
    },
    create(context) {
      // The config is linted once and can report a folder containing only non-JavaScript files.
      const root = dirname(resolve(context.cwd, context.physicalFilename))
      return {
        Program(node) {
          if (isDirectory(join(root, "test")) && isDirectory(join(root, "tests"))) {
            context.report({ node, loc: { line: 1, column: 0 }, messageId: "duplicateTests" })
          }
        },
      }
    },
  },
}
