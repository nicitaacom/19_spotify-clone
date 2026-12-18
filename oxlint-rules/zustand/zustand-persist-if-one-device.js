"use strict"

const path = require("node:path")

const { getZustandStores, isPersistCall } = require("../utils/zustandStores")
const { projectFiles } = require("../utils/zustandFiles")

// A useSet* hook, or a *Fn helper it imports, loads values that can change on another device.
// Only flag fields that persist() saves and a setter writes.
const USE_SET_HOOK_FILE = /^useSet[A-Z]\w*\.tsx?$/
const IMPORT_SOURCE = /from\s+["']([^"']+)["']/g

// one entry per repo root - every useSet* hook's file name + the file names it imports, filled on the 1st store file
const selectFileNamesByRoot = new Map()

function fileNameOf(file) {
  return path.basename(file).replace(/\.tsx?$/, "")
}

function findSelectFileNames(repoRoot) {
  const known = selectFileNamesByRoot.get(repoRoot)
  if (known) return known
  const names = new Set()
  for (const entry of projectFiles(repoRoot).values()) {
    const { file } = entry
    if (!USE_SET_HOOK_FILE.test(path.basename(file))) continue
    names.add(fileNameOf(file))
    for (const match of entry.content.matchAll(IMPORT_SOURCE)) {
      if (/Fn$/.test(path.basename(match[1]))) names.add(path.basename(match[1]))
    }
  }
  selectFileNamesByRoot.set(repoRoot, names)
  return names
}

function isFunctionValue(value) {
  return value.type === "ArrowFunctionExpression" || value.type === "FunctionExpression"
}

function objectKeys(objectExpression) {
  return objectExpression.properties
    .filter(property => property.type === "Property" && property.key.type === "Identifier")
    .map(property => property.key.name)
}

// The state keys one store method puts into set(): set({ x }), set(() => ({ x })), set(state => { return { x } })
function findFieldsSetBy(methodFn) {
  const fields = new Set()
  function visit(node) {
    if (!node || typeof node.type !== "string") return
    if (node.type === "CallExpression" && node.callee.type === "Identifier" && node.callee.name === "set") {
      const setArg = node.arguments[0]
      if (setArg?.type === "ObjectExpression") objectKeys(setArg).forEach(field => fields.add(field))
      if (setArg && isFunctionValue(setArg)) {
        const returned =
          setArg.body.type === "BlockStatement"
            ? setArg.body.body.find(statement => statement.type === "ReturnStatement")?.argument
            : setArg.body
        if (returned?.type === "ObjectExpression") objectKeys(returned).forEach(field => fields.add(field))
      }
    }
    for (const key of Object.keys(node)) {
      if (key === "parent") continue
      const value = node[key]
      if (Array.isArray(value)) value.forEach(visit)
      else if (value && typeof value.type === "string") visit(value)
    }
  }
  visit(methodFn.body)
  return fields
}

// method name -> the persisted fields its set() holds, for every store method that sets at least 1 of them
function findMethodsSettingFields(storeObjectLiterals, persistedFields) {
  const fieldsByMethod = new Map()
  for (const objectLiteral of storeObjectLiterals) {
    for (const property of objectLiteral.properties) {
      if (property.type !== "Property" || property.key.type !== "Identifier" || !isFunctionValue(property.value)) continue
      const fields = [...findFieldsSetBy(property.value)].filter(field => persistedFields.includes(field))
      if (fields.length) fieldsByMethod.set(property.key.name, fields)
    }
  }
  return fieldsByMethod
}

// The fields persist() keeps: the keys of partialize's own object (a ...spread is pickRowsIfOneDeviceFn, already per
// device choice). No partialize = every field of the store that is not a method
function findPersistedFields(optionsArg, storeObjectLiterals) {
  const partialize = optionsArg.properties.find(
    property => property.type === "Property" && property.key.type === "Identifier" && property.key.name === "partialize",
  )
  if (!partialize) {
    return storeObjectLiterals
      .flatMap(objectLiteral => objectLiteral.properties)
      .filter(property => property.type === "Property" && property.key.type === "Identifier" && !isFunctionValue(property.value))
      .map(property => property.key.name)
  }
  const partializeFn = partialize.value
  if (partializeFn.type !== "ArrowFunctionExpression" || partializeFn.body.type !== "ObjectExpression") return []
  return objectKeys(partializeFn.body)
}

module.exports = {
  "zustand-persist-if-one-device": {
    meta: {
      type: "problem",
      docs: {
        description: "a persisted field a useSet* hook sets from a select uses persistIfOneDeviceFn, not persist",
      },
      schema: [],
      messages: {
        useIfOneDevice:
          'The fields {{fields}} are loaded by {{hooks}}. Avoid persisting remote data across devices. Use partialize to keep only browser-specific fields.',
      },
    },
    create(context) {
      const filename = context.filename
      const storeHookName = path.basename(filename).replace(/\.tsx?$/, "")
      if (!/^use\w+Store$/.test(storeHookName)) return {}

      return {
        CallExpression(node) {
          if (!isPersistCall(node, context.sourceCode)) return
          const optionsArg = node.arguments[1]
          if (optionsArg?.type !== "ObjectExpression") return

          const store = getZustandStores(context.sourceCode).find(item => item.persist === node)
          if (!store?.object) return
          const storeObjectLiterals = [store.object]
          const fieldsByMethod = findMethodsSettingFields(
            storeObjectLiterals,
            findPersistedFields(optionsArg, storeObjectLiterals),
          )
          if (!fieldsByMethod.size) return

          const selectFileNames = findSelectFileNames(context.cwd)
          const selectFiles = [...projectFiles(context.cwd).values()].filter(
            entry => entry.file !== filename && selectFileNames.has(fileNameOf(entry.file)) && entry.content.includes(storeHookName),
          )
          const fields = new Set()
          const files = new Set()
          for (const { file, content } of selectFiles) {
            for (const [methodName, methodFields] of fieldsByMethod) {
              if (!new RegExp(`\\b${methodName}\\b`).test(content)) continue
              methodFields.forEach(field => fields.add(field))
              files.add(fileNameOf(file))
            }
          }
          if (!fields.size) return

          context.report({
            node: node.callee,
            messageId: "useIfOneDevice",
            data: { fields: [...fields].join(", "), hooks: [...files].join(", ") },
          })
        },
      }
    },
  },
}
