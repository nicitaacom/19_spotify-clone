"use strict"

const fs = require("node:fs")
const path = require("node:path")

// Docker builds have package.json but no .git. Stay inside the project being linted.
const ROOT_MARKERS = ["package.json", ".git"]

function findRepoRoot(filename, cwd = process.cwd()) {
  const root = path.resolve(cwd)
  let dir = path.dirname(path.resolve(root, filename))
  const relative = path.relative(root, dir)
  if (relative === ".." || relative.startsWith(".." + path.sep) || path.isAbsolute(relative)) return null

  while (true) {
    for (const marker of ROOT_MARKERS) {
      if (fs.existsSync(path.join(dir, marker))) return dir
    }
    if (dir === root) return null
    dir = path.dirname(dir)
  }
}

module.exports = { findRepoRoot }
