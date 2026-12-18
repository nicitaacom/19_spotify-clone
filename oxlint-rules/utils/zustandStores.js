"use strict"

const { isFunction, walk } = require("./componentFunctions")

// Share the result across visitors for the same parse. Editing a file creates a new Program.
const storesByProgram = new WeakMap()
const middleware = new Set(["devtools", "subscribeWithSelector", "immer", "persist", "persistIfOneDeviceFn"])

function definition(identifier, sourceCode) {
  if (identifier?.type !== "Identifier") return
  for (let scope = sourceCode.getScope(identifier); scope; scope = scope.upper) {
    const binding = scope.set.get(identifier.name)
    if (binding) return binding.defs[0]
  }
}

function importedName(identifier, sourceCode) {
  const member = identifier.type === "MemberExpression"
  const binding = definition(member ? identifier.object : identifier, sourceCode)
  if (binding?.type !== "ImportBinding" || !/^zustand(?:\/|$)/.test(binding.parent.source.value)) return
  if (member) {
    if (binding.node.type !== "ImportNamespaceSpecifier") return
    return identifier.computed ? identifier.property.value : identifier.property.name
  }
  if (binding.node.type === "ImportDefaultSpecifier") return "create"
  return binding.node.imported?.name
}

function isPersistCall(node, sourceCode) {
  return node.type === "CallExpression" && importedName(node.callee, sourceCode) === "persist"
}

// create<T>(fn), create<T>()(fn) and const make = create<T>() followed by make(fn).
function factoryOf(call, sourceCode) {
  if (!call.arguments.length) return
  const { callee } = call
  let factory = call
  if (callee.type === "CallExpression" && !callee.arguments.length) factory = callee
  else if (callee.type === "Identifier") {
    const init = definition(callee, sourceCode)?.node.init
    if (init?.type === "CallExpression" && !init.arguments.length) factory = init
  }
  const name = importedName(factory.callee, sourceCode)
  if (name === "create" || name === "createStore") return factory
}

function unwrap(node) {
  while (node?.type === "TSAsExpression" || node?.type === "TSSatisfiesExpression") node = node.expression
  return node
}

function returnedValue(fn) {
  if (!isFunction(fn)) return
  const result = fn.body.type === "BlockStatement"
    ? fn.body.body.find(statement => statement.type === "ReturnStatement")?.argument
    : fn.body
  return unwrap(result)
}

function storeTypeBody(type, types) {
  if (type?.type === "TSTypeReference") type = types.get(type.typeName.name)
  if (type?.type === "TSInterfaceBody" || type?.type === "TSTypeLiteral") return type
}

function analyzeStore(call, factory, sourceCode, types) {
  let creator = unwrap(call.arguments[0])
  let persist
  // The initializer can be stored first: const init = persist(fn, options); create(init).
  const seen = new Set()
  while (creator) {
    const wrapper = creator.type === "Identifier" ? unwrap(definition(creator, sourceCode)?.node.init) : creator
    if (wrapper?.type !== "CallExpression" || seen.has(wrapper)) break
    seen.add(wrapper)
    const name = importedName(wrapper.callee, sourceCode) ?? wrapper.callee.name
    if (!middleware.has(name)) break
    if (name === "persist" || name === "persistIfOneDeviceFn") persist = wrapper
    creator = unwrap(wrapper.arguments[0])
  }

  // persist(set => volumeStore(set), options) delegates to the named creator.
  const result = returnedValue(creator)
  if (result?.type === "CallExpression" && result.callee.type === "Identifier") creator = result.callee
  const creatorId = creator?.type === "Identifier" ? creator : null
  if (creatorId) {
    const declaration = definition(creatorId, sourceCode)?.node
    creator = declaration?.type === "VariableDeclarator" ? unwrap(declaration.init) : declaration
  }
  const value = returnedValue(creator)
  const object = value?.type === "ObjectExpression" ? value : null
  const type = storeTypeBody(factory.typeArguments?.params[0], types)
    ?? storeTypeBody(creator?.returnType?.typeAnnotation, types)
  const id = call.parent.type === "VariableDeclarator" ? call.parent.id : null
  // In createStore<State>()(creator), underline just the factory name.
  const factoryNode = call.callee.type === "CallExpression" ? call.callee.callee : call.callee
  return { call, factoryNode, id, creatorId, object, type, persist }
}

function getZustandStores(sourceCode) {
  const program = sourceCode.ast
  if (storesByProgram.has(program)) return storesByProgram.get(program)
  const stores = []
  storesByProgram.set(program, stores)
  if (!program.body.some(node => node.type === "ImportDeclaration" && /^zustand(?:\/|$)/.test(node.source.value))) {
    return stores
  }
  const types = new Map()
  for (const statement of program.body) {
    const node = statement.declaration ?? statement
    if (node.type === "TSInterfaceDeclaration") types.set(node.id.name, node.body)
    if (node.type === "TSTypeAliasDeclaration") types.set(node.id.name, node.typeAnnotation)
  }
  walk(program, sourceCode.visitorKeys, node => {
    if (node.type !== "CallExpression") return
    const factory = factoryOf(node, sourceCode)
    if (factory) stores.push(analyzeStore(node, factory, sourceCode, types))
  })
  return stores
}

function isExportedStore(id, program) {
  if (id?.type !== "Identifier") return false
  if (id.parent.parent.parent.type === "ExportNamedDeclaration") return true
  return program.body.some(node =>
    (node.type === "ExportDefaultDeclaration" && node.declaration.name === id.name) ||
    (node.type === "ExportNamedDeclaration" && !node.source && node.specifiers.some(s => s.local.name === id.name)),
  )
}

function stripSetterVerb(name) {
  const match = /^(?:set|add|reset|clear|toggle|upd|update|increase|decrease|remove|push|hadd|hdel|hupd)([A-Z].*)$/.exec(name)
  return match?.[1].replace(/^[A-Z]+(?=[A-Z][a-z]|$)|^[A-Z]/, prefix => prefix.toLowerCase())
}

module.exports = {
  definition, importedName, returnedValue,
  getZustandStores, isExportedStore, isPersistCall, stripSetterVerb,
}
