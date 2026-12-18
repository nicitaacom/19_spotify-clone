"use strict"

const path = require("node:path")
const fs = require("node:fs")
const { filesImportingName } = require("../utils/importGraph")
const { projectFiles } = require("../utils/zustandFiles")
const { DID_YOU_MEAN_EMOJI } = require("../utils/messages")

const IMPLEMENTATION_BUCKET_NAMES = new Set([
  "hooks",
  "actions",
  "functions",
  "utils",
  "store",
  "stores",
  "consts",
  "types",
  "interfaces",
])

function pathHasImplementationBucket(appRoot, filename) {
  const dirSegments = path.relative(appRoot, filename).split(path.sep).slice(0, -1)
  return dirSegments.some(segment => IMPLEMENTATION_BUCKET_NAMES.has(segment))
}

const ANYWHERE_BUCKETS = ["shared", "widgets", "features", "libs"]
const ROOT_ANCHORED_BUCKETS = [
  "components",
  "api",
  "store",
  "ts",
  "hooks",
  "functions",
  "classes",
  "utils",
  "actions",
  "consts",
  "user-db",
]

const FOLDER_BUCKETS = ["store", "consts", "functions", "hooks", "components", "types", "interfaces", "ts", "actions", "utils", "shared", "libs"]
const GENERIC_BUCKET_NAMES = new Set([...ROOT_ANCHORED_BUCKETS, ...ANYWHERE_BUCKETS])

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

function getExportedNameNodes(sourceCode) {
  const entries = []
  for (const statement of sourceCode.ast.body) {
    if (statement.type !== "ExportNamedDeclaration" || !statement.declaration) continue
    const declaration = statement.declaration

    if (declaration.type === "TSDeclareFunction") continue
    if (declaration.type === "VariableDeclaration") {
      for (const declarator of declaration.declarations) {
        if (declarator.id.type === "Identifier") entries.push({ name: declarator.id.name, node: declarator.id })
      }
    } else if (declaration.id?.type === "Identifier") {
      entries.push({ name: declaration.id.name, node: declaration.id })
    }
  }
  return entries
}

function getExportedNames(sourceCode) {
  return getExportedNameNodes(sourceCode).map(entry => entry.name)
}

function getUmbrellaChildNames(text, name) {
  const names = new Set()
  for (const match of text.matchAll(/export\s*\{\s*([A-Za-z_$][\w$]*)\s*\}\s*from\s*["'](\.\/[^"']+)["']/g)) {
    const [, exportedName, source] = match
    const isSelfNamedSubfolder = new RegExp(`^\\./${exportedName}/${exportedName}$`).test(source)
    const isFlatFile = source === `./${exportedName}`
    if (isSelfNamedSubfolder || isFlatFile) names.add(exportedName)
  }
  if (name && names.has(name)) return new Set()
  return names
}

function getUmbrellaChildNamesFor(appRoot, folder, name) {
  const files = projectFiles(path.dirname(appRoot))
  for (const ext of [".ts", ".tsx"]) {
    const index = files.get(path.join(appRoot, folder, name, "index" + ext))
    if (index) return getUmbrellaChildNames(index.content, name)
  }
  return new Set()
}

function isNestedRealModuleChild(appRoot, segments) {
  if (segments.length < 5 || FOLDER_BUCKETS.includes(segments[3])) return false
  const prefix = path.join(appRoot, ...segments.slice(0, 4)) + path.sep
  const children = new Set()
  let ownsState = false
  for (const { file, content } of projectFiles(path.dirname(appRoot)).values()) {
    if (!file.startsWith(prefix)) continue
    const parts = file.slice(prefix.length).split(path.sep)
    if (parts.length > 1 && /^[A-Z]/.test(parts[0])) children.add(parts[0])
    if (parts.includes("store") || (parts.includes("hooks") && /\bawait\b/.test(content))) ownsState = true
  }
  return ownsState && children.size < 2
}

function getOwnerKey(segments, appRoot) {

  if (!segments[0] || segments[0] === ".." || segments[0] === ".") return null
  const isRouteGroup = /^\(.+\)$/.test(segments[0])
  if (isRouteGroup || segments[0] === "widgets" || segments[0] === "modules") {
    const isWidgetOrModule = segments[0] === "widgets" || segments[0] === "modules"
    if (appRoot && isWidgetOrModule && segments.length >= 3) {
      const childNames = getUmbrellaChildNamesFor(appRoot, segments[0], segments[1])
      if (childNames.has(segments[2])) {
        if (isNestedRealModuleChild(appRoot, segments)) return segments.slice(0, 4).join("/")
        return segments.slice(0, 3).join("/")
      }
    }
    return segments.slice(0, 2).join("/")
  }
  if (GENERIC_BUCKET_NAMES.has(segments[0])) return null
  return segments[0]
}

function findHookFunctionNode(ast, exportedName) {
  for (const node of ast.body) {
    if (node.type !== "ExportNamedDeclaration" || !node.declaration) continue
    const decl = node.declaration
    if (decl.type === "FunctionDeclaration" && decl.id?.name === exportedName) return decl
    if (decl.type === "VariableDeclaration") {
      for (const declarator of decl.declarations) {
        if (
          declarator.id?.name === exportedName &&
          declarator.init &&
          (declarator.init.type === "ArrowFunctionExpression" || declarator.init.type === "FunctionExpression")
        ) {
          return declarator.init
        }
      }
    }
  }
  return null
}

function hasReturnWithValueInOwnScope(functionNode) {
  let found = false
  function walk(node) {
    if (found || !node || typeof node !== "object") return
    if (
      node !== functionNode &&
      (node.type === "FunctionDeclaration" || node.type === "FunctionExpression" || node.type === "ArrowFunctionExpression")
    ) {
      return // a nested function's own scope - its return statements aren't the outer hook's
    }
    if (node.type === "ReturnStatement" && node.argument) {
      found = true
      return
    }
    for (const key in node) {
      if (key === "parent" || key === "loc" || key === "range") continue
      const value = node[key]
      if (Array.isArray(value)) value.forEach(walk)
      else if (value && typeof value.type === "string") walk(value)
    }
  }
  walk(functionNode.body)
  return found
}

function isZeroParamVoidHook(ast, exportedName) {
  const fn = findHookFunctionNode(ast, exportedName)
  return fn?.params.length === 0 && !hasReturnWithValueInOwnScope(fn)
}

// Report on the declaration, including when a separate file is the only reader.
function isSecondarySelfNamedComponent(filename, myOwner) {
  const dirBasename = path.basename(path.dirname(filename))
  const fileBasenameNoExt = path.basename(filename).replace(/\.tsx?$/, "")
  if (dirBasename !== fileBasenameNoExt) return false
  const moduleName = myOwner.split("/").pop()
  return dirBasename !== moduleName
}

function findLastBucketName(appRoot, filename) {
  const dirSegments = path.relative(appRoot, filename).split(path.sep).slice(0, -1)
  for (let i = dirSegments.length - 1; i >= 0; i--) {
    if (IMPLEMENTATION_BUCKET_NAMES.has(dirSegments[i])) return dirSegments[i]
  }
  return null
}

function getImporterFeatureDir(appRoot, importerFile) {
  const dirSegments = path.relative(appRoot, importerFile).split(path.sep).slice(0, -1)
  if (dirSegments.length > 0 && IMPLEMENTATION_BUCKET_NAMES.has(dirSegments[dirSegments.length - 1])) {
    return dirSegments.slice(0, -1)
  }
  return dirSegments
}

function isDifferentTopLevelOwner(myOwner, importerOwner) {
  if (!importerOwner || importerOwner === myOwner) return false
  if (importerOwner.startsWith(`${myOwner}/`)) return false
  if (myOwner.startsWith(`${importerOwner}/`)) return false
  return true
}

function getDestructuredPropsAtCallSites(fileContent, hookNames) {
  const props = new Set()
  for (const hookName of hookNames) {
    if (!/^use[A-Z]/.test(hookName)) continue
    const callRegex = new RegExp(`(?:const|let)\\s*\\{\\s*([^}]*?)\\s*\\}\\s*=\\s*${hookName}(?:\\.getState\\(\\)|\\(\\))`, "g")
    let match
    while ((match = callRegex.exec(fileContent))) {
      for (const rawField of match[1].split(",")) {

        const fieldName = rawField.trim().split(":")[0].split("=")[0].trim()
        if (fieldName) props.add(fieldName)
      }
    }
  }
  return props
}

function readFilesJoined(files) {
  return files
    .map(file => {
      try {
        return fs.readFileSync(file, "utf8")
      } catch {
        return ""
      }
    })
    .join("\n")
}

const MODAL_LIFECYCLE_FIELDS = new Set(["isOpen", "openModal", "closeModal"])

const MODAL_HOOK_NAME_RE = /^use[A-Z]\w*Modal$/

function isGenericModalLifecycleOnlyImporter(file, hookNames) {
  if (/Provider\.tsx?$/.test(file)) return true
  let content
  try {
    content = fs.readFileSync(file, "utf8")
  } catch {
    return false
  }
  const props = getDestructuredPropsAtCallSites(content, hookNames)
  if (props.size === 0) return false // couldn't parse the call site - don't silently hide real evidence
  return [...props].every(prop => MODAL_LIFECYCLE_FIELDS.has(prop))
}

function importsThroughOwnersIndex(importerFile, myOwner) {
  let content
  try {
    content = fs.readFileSync(importerFile, "utf8")
  } catch {
    return false
  }
  const escapedOwner = myOwner.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const indexImportRegex = new RegExp(`from\\s+["']@/${escapedOwner}(?:/index)?["']`)
  return indexImportRegex.test(content)
}

module.exports = {
  "check-importers": {
    meta: {
      type: "suggestion",
      docs: {
        description:
          "check who actually imports an implementation-bucket file living inside one umbrella-widget child, comparing ONLY against that same umbrella's other named children - warn when reality (single other-child owner, or shared across 2+ other children) disagrees with where it currently lives",
      },
      schema: [],
      messages: {
        noRealImporter:
          'No imports found for "{{names}}". Check framework entry points and dynamic imports before removing it.',
        singleOutsideOwner:
          '"{{basename}}" lives inside "{{myOwner}}", but its only importer among "{{umbrellaPrefix}}"\'s own children is "{{owner}}" ({{ownerFiles}}) - it was never actually this child\'s own file. Move it to live beside "{{owner}}" instead.',
        singleExternalOwner:
          '"{{basename}}" lives inside "{{myOwner}}", but its only importer is "{{owner}}" ({{ownerFiles}}) - a completely different module, not even another named child inside "{{umbrellaPrefix}}" - it was never actually "{{myOwner}}"\'s own file. Move it to live beside "{{owner}}" instead.',
        crossFeatureSingleImporter:
          `"{{basename}}" lives inside "{{myOwner}}", but its only importer is "{{importerFile}}" ({{importerOwner}}) - it was never actually shared. ${DID_YOU_MEAN_EMOJI}Did you mean to move it to "{{suggestedPath}}" instead?`,
        sharedAcrossChildren:
          '"{{basename}}" lives inside "{{myOwner}}", but {{reason}} - it\'s a genuinely shared concept born inside the wrong child by accident. Move it (and any close relatives - its own store/type) into "app/features/<name>/" so both sides can reach it without either owning the other, or if it\'s exception of wrong - document it instead of blindly trusting this rule.',
        usedInternallyAndByOtherChild: "{{message}}",
      },
    },
    create(context) {
      const filename = context.filename ?? context.getFilename()
      const appRoot = path.join(context.cwd, "app")
      if (!filename.startsWith(appRoot + path.sep)) return {}

      return {
        Program(node) {
          const sourceCode = context.sourceCode ?? context.getSourceCode()

          const names = getExportedNames(sourceCode)
          if (names.length === 0) return

          const repoRoot = path.dirname(appRoot)
          const myOwner = getOwnerKey(path.relative(appRoot, filename).split(path.sep), appRoot)

          const isBareImplementationBucketFile = pathHasImplementationBucket(appRoot, filename)
          const isSecondaryComponent = myOwner ? isSecondarySelfNamedComponent(filename, myOwner) : false
          const needsUnusedCheck = isBareImplementationBucketFile || isSecondaryComponent

          const importerFiles = needsUnusedCheck
            ? [...new Set(names.flatMap(name => filesImportingName(repoRoot, filename, name)))]
            : null

          if (needsUnusedCheck && importerFiles.length === 0) {
            const basename = path.basename(filename)
            const basenameNoExt = basename.replace(/\.tsx?$/, "")
            const loc = getMainExportLineLoc(node, sourceCode, basenameNoExt)
            context.report({
              loc,
              messageId: "noRealImporter",
              data: { names: names.join(", ") },
            })
            return
          }

          if (names.some(name => MODAL_HOOK_NAME_RE.test(name))) return

          if (!myOwner) return
          const myOwnerSegments = myOwner.split("/")

          if (!isBareImplementationBucketFile && !isSecondaryComponent) return

          if (myOwnerSegments.length < 3) {
            if (importerFiles.length !== 1) return
            const importerFile = importerFiles[0]

            if (importsThroughOwnersIndex(importerFile, myOwner)) return
            const importerSegments = path.relative(appRoot, importerFile).split(path.sep)
            const importerOwner = getOwnerKey(importerSegments, appRoot)
            if (!isDifferentTopLevelOwner(myOwner, importerOwner)) return

            const basename = path.basename(filename)
            const basenameNoExt = basename.replace(/\.tsx?$/, "")

            if (isZeroParamVoidHook(node, basenameNoExt)) return

            if (/Provider\.tsx?$/.test(path.basename(importerFile))) return

            const loc = getMainExportLineLoc(node, sourceCode, basenameNoExt)

            const bucket = isSecondaryComponent && !isBareImplementationBucketFile ? "components" : (findLastBucketName(appRoot, filename) ?? "actions")
            const suggestedBasename = isSecondaryComponent && !isBareImplementationBucketFile ? `${basenameNoExt}/${basename}` : basename
            const featureDir = getImporterFeatureDir(appRoot, importerFile).join("/")
            const suggestedPath = `app/${featureDir}/${bucket}/${suggestedBasename}`
            context.report({
              loc,
              messageId: "crossFeatureSingleImporter",
              data: {
                basename,
                myOwner,
                importerOwner,
                importerFile: path.relative(repoRoot, importerFile),
                suggestedPath,
              },
            })
            return
          }

          const umbrellaPrefix = myOwnerSegments.slice(0, 2).join("/")

          let hasInternalImporter = false
          const coChildOwners = new Set()
          const filesByCoChildOwner = new Map()

          const externalImporterFiles = []

          for (const importerFile of importerFiles) {
            const importerSegments = path.relative(appRoot, importerFile).split(path.sep)
            const importerOwner = getOwnerKey(importerSegments, appRoot)
            if (importerOwner === myOwner) {
              hasInternalImporter = true
              continue
            }

            if (importsThroughOwnersIndex(importerFile, myOwner)) continue

            if (importerOwner && importerOwner.startsWith(`${myOwner}/`)) {
              hasInternalImporter = true
              continue
            }
            const isSameUmbrellaCoChild =
              importerOwner !== null && importerOwner.split("/").length >= 3 && importerOwner.startsWith(`${umbrellaPrefix}/`)
            if (isSameUmbrellaCoChild) {

              if (!isGenericModalLifecycleOnlyImporter(importerFile, names)) {
                coChildOwners.add(importerOwner)
                if (!filesByCoChildOwner.has(importerOwner)) filesByCoChildOwner.set(importerOwner, [])
                filesByCoChildOwner.get(importerOwner).push(importerFile)
              }
              continue
            }
            externalImporterFiles.push(importerFile)
          }

          if (coChildOwners.size === 0) {

            if (!hasInternalImporter && externalImporterFiles.length > 0) {
              const realExternalFiles = externalImporterFiles.filter(file => !isGenericModalLifecycleOnlyImporter(file, names))
              const externalOwners = new Set(
                realExternalFiles.map(file => {
                  const segments = path.relative(appRoot, file).split(path.sep)
                  return getOwnerKey(segments, appRoot) ?? segments[0]
                }),
              )
              if (externalOwners.size === 1) {
                const owner = [...externalOwners][0]
                const basename = path.basename(filename)
                const basenameNoExt = basename.replace(/\.tsx?$/, "")
                const loc = getMainExportLineLoc(node, sourceCode, basenameNoExt)
                const ownerFiles = realExternalFiles.map(file => path.relative(repoRoot, file)).join(", ")
                context.report({
                  loc,
                  messageId: "singleExternalOwner",
                  data: { basename, myOwner, umbrellaPrefix, owner, ownerFiles },
                })
              }
            }
            return
          }

          const basename = path.basename(filename)
          const basenameNoExt = basename.replace(/\.tsx?$/, "")
          const loc = getMainExportLineLoc(node, sourceCode, basenameNoExt)

          const describeOwnerFiles = owner =>
            (filesByCoChildOwner.get(owner) ?? []).map(file => path.relative(repoRoot, file)).join(", ")

          if (!hasInternalImporter && coChildOwners.size === 1) {
            const owner = [...coChildOwners][0]
            context.report({
              loc,
              messageId: "singleOutsideOwner",
              data: { basename, myOwner, umbrellaPrefix, owner, ownerFiles: describeOwnerFiles(owner) },
            })
            return
          }

          if (hasInternalImporter && coChildOwners.size >= 1) {
            const relFilePath = path.relative(repoRoot, filename)
            const numberedList = [myOwner, ...coChildOwners]
              .map((owner, i) => {
                const ownerFiles = describeOwnerFiles(owner)
                return ` ${i + 1}. ${owner}${ownerFiles ? ` → ${ownerFiles}` : ""}`
              })
              .join("\n")
            const umbrellaChildSingular = umbrellaPrefix.split("/").pop().replace(/s$/, "").toLowerCase()

            const suggestionLines = [...coChildOwners].map(owner => {
              const content = readFilesJoined(filesByCoChildOwner.get(owner) ?? [])
              const props = getDestructuredPropsAtCallSites(content, names)
              const childName = owner.split("/").pop()
              const suggestedHook = `use${childName}`
              return props.size > 0
                ? `${DID_YOU_MEAN_EMOJI}did you mean to move ${[...props].join(", ")} to ${suggestedHook}? (SRP)`
                : `${DID_YOU_MEAN_EMOJI}did you mean to move whatever "${describeOwnerFiles(owner)}" actually reads out of "${basenameNoExt}" into ${suggestedHook}? (SRP)`
            })

            let externalSection = ""

            const realExternalImporterFiles = externalImporterFiles.filter(
              file => !isGenericModalLifecycleOnlyImporter(file, names),
            )
            const externalOwnerLabels = new Set(
              realExternalImporterFiles.map(file => {
                const segments = path.relative(appRoot, file).split(path.sep)
                return getOwnerKey(segments, appRoot) ?? segments[0]
              }),
            )
            if (externalOwnerLabels.size >= 2) {
              const externalList = realExternalImporterFiles
                .map((file, i) => ` ${i + 1}. ${path.relative(repoRoot, file)}`)
                .join("\n")
              const externalProps = getDestructuredPropsAtCallSites(readFilesJoined(realExternalImporterFiles), names)
              const propsDisplay = externalProps.size > 0 ? [...externalProps].join(", ") : names.join(", ")
              externalSection =
                `\n\nit's also imported outside "${umbrellaPrefix}" entirely:\n${externalList}\n\n` +
                `so is "${propsDisplay}" really "${myOwner}"'s own state, or does it deserve its own store in ` +
                `app/features/<name>/ that every one of these reaches the same way, none owning it?`
            }

            const message =
              `"${relFilePath}" importers:\n${numberedList}\n\n` +
              `so this is a cross-${umbrellaChildSingular} dependency - means it does not make sense to move ${names.join(", ")}\n` +
              ` from: ${relFilePath}\n` +
              ` to: any other folder\n\n` +
              `better would be to separate responsibilities - "${[...coChildOwners].map(describeOwnerFiles).join('", "')}" shouldn't be importer of "${basenameNoExt}"\n` +
              `${suggestionLines.join("\n")}` +
              externalSection +
              "\n(or if it's exception of wrong - document it instead of blindly trusting this rule)"

            context.report({ loc, messageId: "usedInternallyAndByOtherChild", data: { message } })
            return
          }

          const reason = `it has importers in ${coChildOwners.size} different named children ("${[...coChildOwners].join('", "')}")`
          context.report({ loc, messageId: "sharedAcrossChildren", data: { basename, myOwner, reason } })
        },
      }
    },
  },
}
