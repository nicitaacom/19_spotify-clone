"use strict"

// Rule "no-unused-images": report a .png / .jpg / .jpeg / .webp file that nothing in the repo shows.
//
// Oxlint visits source files. Run once on next.config.js and name each image in its diagnostic.
//
// An image counts as USED when any of these names it:
//
//   1. a markdown embed in any .md - ![alt](path) or <img src="path"> - relative to the .md's own
//      folder, or from the repo root ("/public/docs/x.png"), %20 decoded. A link with no "!" in front
//      ([screenshot](path.png)) counts too - deleting the file would break that link
//   2. a quoted path in any .ts/.tsx/.js/.css/.json - "/gmail.png" is public/gmail.png, the path
//      next/image's <Image src> reads. A literal is enough, not only one written inside <Image src="...">:
//      AreYouSureModal keeps its paths in data arrays that reach <Image src={step.image}> through a
//      variable, and reading only the JSX attribute reported every one of those as unused
//   3. a template path - `${BASE}/del-sent.png` reads BASE from the same file's own
//      `const BASE = "/areYouSureModal/resolveConflicts"`; a slot with no such const
//      (`/aiModels/${provider}.png`) matches every file in that one folder
//   4. a css url(...)
//
// A backtick mention in a .md (`public/docs/x.png`) is not a use - the doc names the file but never
// renders it. Neither is a mention in a code comment written with no quotes.
//
// TODO/ is never reported and never read: it is his own screenshot inbox (a screenshot there is a task
// still to plan, deleted = done), and gitignored, so the push gate's clone of HEAD never has it.
//
// Never fixable, on purpose - an unused image has two settlements and only he knows which: embed it
// where it belongs (a plan's "## 📸 Screenshots", a dev_readme), or delete it.
//
// 👎 Bad (on disk, no .md embeds it, no code names it):
//   app/(routes)/scraper/plans/screenshots/08.09.2026 at 13-23.jpg
//
// 👍 Good (the plan that owns it renders it):
//   ## 📸 Screenshots
//   ![job 34 35 37 grey while 38+ are done](./screenshots/08.09.2026%20at%2013-23.jpg)

const fs = require("fs")
const path = require("path")

const IMAGE_PATTERN = /\.(png|jpe?g|webp)$/i
const SKIPPED_FOLDERS = new Set(["node_modules", ".git", ".next", "out", "build", "dist", "coverage", "output", "TODO"])
// a leftover background-agent worktree holds a full copy of every doc - its "/public/..." embeds
// would mark the real repo's images as used
const SKIPPED_NESTED_FOLDERS = new Set(["worktrees"])
const MARKDOWN_FILE = /\.mdx?$/i
const CODE_FILE = /\.(ts|tsx|js|jsx|mjs|cjs|css|scss|json|html)$/i
// a data dump over this size holds no image path worth the read
const MAX_TEXT_FILE_BYTES = 2 * 1024 * 1024

// ![alt](path) or [text](path) - the alt allows one level of nested [...]; <path with spaces> or path "title"
const MARKDOWN_EMBED = /!?\[(?:[^\][]|\[[^\]]*\])*\]\(\s*(?:<([^>]+)>|([^)\s]+))(?:\s+"[^"]*")?\s*\)/g
const HTML_IMG_SRC = /<img\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/gi
// a quoted string ending in an image extension - "/gmail.png", './shot.jpg', `/aiModels/${name}.png`
const QUOTED_IMAGE_PATH = /(["'`])([^"'`\n]*?\.(?:png|jpe?g|webp)(?:[?#][^"'`\n]*)?)\1/gi
const CSS_URL = /url\(\s*["']?([^"')\s]+\.(?:png|jpe?g|webp)(?:[?#][^"')\s]*)?)["']?\s*\)/gi
// a ${...} slot inside a template path - stands for one path segment, never a whole folder chain
const TEMPLATE_SLOT = /\$\{[^}]*\}/g
const NAMED_SLOT = /\$\{\s*([A-Za-z_$][\w$]*)\s*\}/g
const SLOT_MARKER = "\u0000"
// const BASE = "/areYouSureModal/resolveConflicts" - what a ${BASE} slot in the same file stands for
const STRING_CONST = /\bconst\s+([A-Za-z_$][\w$]*)\s*=\s*(["'`])([^"'`$\n]*)\2/g

function decodePath(rawPath) {
  let decoded = rawPath.replace(/[?#].*$/, "")
  if (/^https?:\/\//i.test(decoded)) {
    try {
      decoded = new URL(decoded).pathname
    } catch {
      return null
    }
  }
  try {
    return decodeURIComponent(decoded)
  } catch {
    return decoded
  }
}

// every file a referenced path could point at - resolved generously on purpose: a false "used" is
// invisible, a false "unused" sends him looking for an image outreach-tool really shows
function candidatePaths(rawPath, fromDir, repoRoot) {
  const decoded = decodePath(rawPath)
  if (!decoded) return []
  const fromRoot = decoded.replace(/^\/+/, "")
  const candidates = [path.join(repoRoot, fromRoot), path.join(repoRoot, "public", fromRoot)]
  if (!decoded.startsWith("/")) candidates.push(path.resolve(fromDir, decoded))
  return candidates
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

function addReference(used, rawPath, fromDir, repoRoot) {
  if (!IMAGE_PATTERN.test(rawPath.replace(/[?#].*$/, ""))) return
  if (!rawPath.includes("${")) {
    for (const candidate of candidatePaths(rawPath, fromDir, repoRoot)) used.paths.add(candidate)
    return
  }
  const marked = rawPath.replace(TEMPLATE_SLOT, SLOT_MARKER)
  for (const candidate of candidatePaths(marked, fromDir, repoRoot)) {
    const source = candidate.split(SLOT_MARKER).map(escapeRegExp).join("[^/]*")
    used.patterns.push(new RegExp(`^${source}$`))
  }
}

function collectUsed(repoRoot) {
  const images = []
  const used = { paths: new Set(), patterns: [] }
  const pendingFolders = [repoRoot]

  while (pendingFolders.length > 0) {
    const folder = pendingFolders.pop()
    let entries
    try {
      entries = fs.readdirSync(folder, { withFileTypes: true })
    } catch {
      continue
    }

    for (const entry of entries) {
      if (entry.name.startsWith(".") || entry.isSymbolicLink()) continue
      const fullPath = path.join(folder, entry.name)
      if (entry.isDirectory()) {
        const isSkipped =
          SKIPPED_FOLDERS.has(entry.name) || (SKIPPED_NESTED_FOLDERS.has(entry.name) && folder !== repoRoot)
        if (!isSkipped && fullPath !== path.join(repoRoot, "public", "codecs")) pendingFolders.push(fullPath)
        continue
      }

      if (!entry.isFile()) continue
      if (IMAGE_PATTERN.test(entry.name)) {
        images.push(fullPath)
        continue
      }

      const isMarkdown = MARKDOWN_FILE.test(entry.name)
      if (!isMarkdown && !CODE_FILE.test(entry.name)) continue

      let text
      try {
        if (fs.lstatSync(fullPath).size > MAX_TEXT_FILE_BYTES) continue
        text = fs.readFileSync(fullPath, "utf8")
      } catch {
        continue
      }

      if (isMarkdown) {
        for (const match of text.matchAll(MARKDOWN_EMBED)) addReference(used, match[1] ?? match[2], folder, repoRoot)
        for (const match of text.matchAll(HTML_IMG_SRC)) addReference(used, match[1], folder, repoRoot)
        continue
      }

      const stringConsts = new Map([...text.matchAll(STRING_CONST)].map(match => [match[1], match[3]]))
      for (const match of text.matchAll(QUOTED_IMAGE_PATH)) {
        const withConsts = match[2].replace(NAMED_SLOT, (slot, name) => stringConsts.get(name) ?? slot)
        addReference(used, withConsts, folder, repoRoot)
      }
      for (const match of text.matchAll(CSS_URL)) addReference(used, match[1], folder, repoRoot)
    }
  }

  return { images, used }
}

module.exports = {
  "no-unused-images": {
    meta: {
      type: "suggestion",
      docs: {
        description:
          "report a .png/.jpg/.jpeg/.webp file that no .md embeds and no code names (<Image src>, a src string, a css url())",
      },
      schema: [],
      messages: {
        unusedImage:
          "`{{imagePath}}` is not shown anywhere - no .md embeds it (![alt](path)), no code names its path " +
          '(<Image src="/..."> or any "/...png" string, a css url()). Embed it where it belongs (a plan\'s ' +
          '"## 📸 Screenshots", a dev_readme) or delete it - never deleted automatically, only you know which.',
      },
    },

    create(context) {
      return {
        Program() {
          const root = path.dirname(path.resolve(context.cwd, context.physicalFilename))
          const { images, used } = collectUsed(root)
          for (const imagePath of images) {
            if (used.paths.has(imagePath) || used.patterns.some(pattern => pattern.test(imagePath))) continue
            context.report({
              loc: { line: 1, column: 0 },
              messageId: "unusedImage",
              data: { imagePath: path.relative(root, imagePath) },
            })
          }
        },
      }
    },
  },
}
