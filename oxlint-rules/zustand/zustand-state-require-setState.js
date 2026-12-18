"use strict"

const { getZustandStores, stripSetterVerb } = require("../utils/zustandStores")

// This rule checks the state/setState relationship in BOTH directions:
//   A. state requires setState to exist - signal 1 below is the GATE that decides whether the
//      rest of this rule applies at all; signals 2-4 are supporting evidence checked ONLY once
//      signal 1 already fired, never independently:
//      1. no real state field anywhere (every property is a function) - THE actual violation
//      2. `await` used inside one of its own function properties
//      3. another store's `.getState()` called inside one of its own function properties
//         (reaching into a DIFFERENT store's state instead of using this store's own `get()`)
//      4. `new XxxSDK()` constructed inside one of its own function properties
//      A store that DOES hold real state calling e.g. useLoading.getState() to coordinate a
//      shared loading flag (useMetricStatsModal, useAddEAModal, ~10 others in this codebase) is
//      completely normal cross-store coordination, not this smell - signals 2-4 only mean
//      something once signal 1 has already proven the store has nothing of its own to justify
//      existing.
//   B. setState requires state to exist - a property shaped like a setter (setX/addX/...) whose
//      OWN set() call never writes a key that's a real property in this store. Checked
//      independently of direction A - a store can hold real state AND still have one setter
//      pointing at nothing. This reads what the setter's own set(...) call actually writes
//      (walking into `set(state => ({...}))`, `set(() => ({...}))`, and a block body's own
//      `return {...}` statements) rather than guessing the expected state name by stripping the
//      verb off the setter's OWN name - a name-only guess flags legitimate patterns as pointing
//      at nothing: addEnv writing into the `inputEnvs` array, setXThreadTweet(index, value)
//      writing one item into the `xThreadTweets` array, setEmailsForKey(key, emails) writing
//      into the `emails` Record under a dynamic key, resetSteps resetting `currentStep` +
//      `totalSteps` together. A set() call that writes ANY real property in the store counts -
//      it doesn't need to be named after the setter. A spread (`...state.x`) or computed key
//      (`[key]: value`) inside the written object means the exact key is unknowable and stays
//      silent rather than risk a false flag. A setter-shaped function that never calls set() at
//      all still falls back to the name-based guess - that's the one shape genuinely worth
//      flagging on name alone.
//
// 👎 Bad (direction A) - minimal repro of signal 1: the returned object has ONE property, and that
// property is a function. No state field anywhere in this store:
//   export const useThing = create<ThingStore>(() => ({
//     🔻
//     doThing: () => console.log("did it"),
//   }))
// 👍 Good (direction A) - the same store with a real state field added. Now create() earns its keep:
//   export const useThing = create<ThingStore>((set, get) => ({
//     ▼
//     thing: null,
//     doThing: () => console.log(get().thing),
//   }))
//
// 👎 Bad (direction B) - "thing" state exists, but its setter is named for a DIFFERENT property
// ("otherThing") that this store never declares - setSomething with no matching "something":
//   export const useThing = create<ThingStore>(set => ({
//     thing: null,
//     🔻🔻🔻🔻🔻🔻🔻🔻🔻🔻
//     setOtherThing: otherThing => set({ otherThing }),
//   }))
// 👍 Good (direction B) - the setter's name matches a real property in the same store:
//   export const useThing = create<ThingStore>(set => ({
//     thing: null,
//     ▼▼▼▼▼▼▼
//     setThing: thing => set({ thing }),
//   }))
//
// Real incident (2026-07-25, Nikita), useMailboxFromNameToast.ts - direction A, signal 1 (0 state
// fields, 1 function property, `setEmailFromName`), PLUS all 3 supporting signals firing on that
// one function: `await`, another store's `.getState()`, `new EmailsSDK()`. The real fix was
// deleting useMailboxFromNameToast.ts entirely and adding setEmailFromName as a method on
// useAccountsStore (which already owns emailFromNames, the state that function actually writes to)
// - not inventing a new store with nothing of its own to hold.

// A property counts as "real state" if its value is anything other than a function - a
// data literal/array/object/null/undefined default, or a value read from another store's
// getState() at store-creation time. Functions (the store's own actions) never count, whether
// declared as `key: value => ...`, `key(...) {...}` (method shorthand), or `key: function() {}`.
function isFunctionValue(propertyValue) {
  return propertyValue.type === "ArrowFunctionExpression" || propertyValue.type === "FunctionExpression"
}

// A `...initialState` spread (useScheduledEmails.ts's own pattern - state pulled from a separate
// object instead of listed inline) almost always brings real state fields in with it - there's no
// cheap way to look inside the spread's own source object from here, so a spread on its own counts
// as proof of state rather than being skipped, keeping this rule silent on a store that spreads
// its state in instead of listing it property-by-property.
function hasRealStateProperty(objectLiteral) {
  return objectLiteral.properties.some(property => {
    if (property.type === "SpreadElement") return true
    if (property.type !== "Property") return false
    if (property.method) return false // method shorthand (`key() {}`) is always a function
    return !isFunctionValue(property.value)
  })
}

function countFunctionProperties(objectLiteral) {
  return objectLiteral.properties.filter(property => {
    if (property.type !== "Property") return false
    return property.method || isFunctionValue(property.value)
  }).length
}

// Reads what a setter-shaped function's OWN set(...) call(s) actually write, so
// findSetterWithNoStateName can check "does this setter write ANY real state property" instead
// of guessing a single expected name from the setter's own identifier. Walks the whole function
// body (not just the top level) so a set() call inside a conditional/early-return still counts.
function collectSetCallWrites(functionNode) {
  const writtenKeys = new Set()
  let sawSetCall = false
  let hasUnknownKey = false

  function collectObjectKeys(objectExpression) {
    for (const property of objectExpression.properties) {
      if (property.type !== "Property" || property.computed || property.key.type !== "Identifier") {
        hasUnknownKey = true // SpreadElement or a computed `[key]: value` - the real key isn't statically knowable
        continue
      }
      writtenKeys.add(property.key.name)
    }
  }

  // A block-bodied set() callback (`set(state => { ...; return {...} })`) writes through its own
  // `return {...}` statement(s) instead of an implicit-return object - walked separately so a
  // nested function's OWN return statements (e.g. inside a .map callback) aren't mistaken for
  // this set() callback's return.
  function walkForReturns(node) {
    if (!node || typeof node.type !== "string") return
    if (node.type === "ArrowFunctionExpression" || node.type === "FunctionExpression") return
    if (node.type === "ReturnStatement" && node.argument && node.argument.type === "ObjectExpression") {
      collectObjectKeys(node.argument)
    }
    for (const key in node) {
      if (key === "parent") continue
      const value = node[key]
      if (Array.isArray(value)) value.forEach(walkForReturns)
      else if (value && typeof value.type === "string") walkForReturns(value)
    }
  }

  function collectFromSetArgument(argument) {
    if (!argument) return
    if (argument.type === "ObjectExpression") {
      collectObjectKeys(argument)
      return
    }
    if (argument.type === "ArrowFunctionExpression" || argument.type === "FunctionExpression") {
      if (argument.body.type === "ObjectExpression") collectObjectKeys(argument.body)
      else if (argument.body.type === "BlockStatement") walkForReturns(argument.body)
    }
  }

  function walkForSetCalls(node) {
    if (!node || typeof node.type !== "string") return
    if (node.type === "CallExpression" && node.callee.type === "Identifier" && node.callee.name === "set") {
      sawSetCall = true
      collectFromSetArgument(node.arguments[0])
    }
    for (const key in node) {
      if (key === "parent") continue
      const value = node[key]
      if (Array.isArray(value)) value.forEach(walkForSetCalls)
      else if (value && typeof value.type === "string") walkForSetCalls(value)
    }
  }

  walkForSetCalls(functionNode.body ?? functionNode)
  return { sawSetCall, writtenKeys, hasUnknownKey }
}

// The other half of "state requires setState": a property SHAPED like a setter (setX/addX/...,
// see zustand-state-setter-pairing.js's SETTER_VERB_PREFIXES) whose own set(...) call never
// writes a key that's a real property in this store. Reuses stripSetterVerb so both rules agree
// on what counts as a setter-shaped name - this rule only asks "does it write real state at
// all", the pairing rule asks "is the pair adjacent with a blank line after it".
function findSetterWithNoStateName(objectLiteral) {
  const propertyNames = new Set(
    objectLiteral.properties
      .filter(property => property.type === "Property" && property.key.type === "Identifier")
      .map(property => property.key.name),
  )

  // A `...initialState` spread (useScheduledEmails.ts's own pattern, same as
  // hasRealStateProperty's comment above) brings real state fields into this store without
  // listing them as properties of this object literal - propertyNames only sees the fields
  // listed directly, never the spread's own source object, so a store with any spread stays
  // lenient on both checks below rather than risk flagging a setter whose matching field
  // genuinely exists, just inside the spread.
  const hasStoreSpread = objectLiteral.properties.some(property => property.type === "SpreadElement")

  for (const property of objectLiteral.properties) {
    if (property.type !== "Property" || property.key.type !== "Identifier") continue
    if (!property.method && !isFunctionValue(property.value)) continue // not setter-shaped at all

    const strippedName = stripSetterVerb(property.key.name)
    if (!strippedName) continue // not a recognized setter verb

    const { sawSetCall, writtenKeys, hasUnknownKey } = collectSetCallWrites(property.value)

    if (!sawSetCall) {
      // Never touches this store's own state at all - the name-based guess is the only signal
      // left, and it's the one shape genuinely worth flagging on name alone.
      if (hasStoreSpread || propertyNames.has(strippedName)) continue
      return { setterName: property.key.name, stateName: strippedName }
    }

    if (hasUnknownKey) continue // a spread/computed key could be hiding a real match - stay silent
    if (writtenKeys.size === 0) continue // set() called with nothing statically readable - stay silent
    if (hasStoreSpread) continue // the written key could be one of the spread's own fields
    if ([...writtenKeys].some(key => propertyNames.has(key))) continue // writes at least one real property

    return { setterName: property.key.name, stateName: [...writtenKeys].join(", ") || strippedName }
  }
  return null
}

function getSdkConstructionName(node) {
  if (node.type !== "NewExpression") return null
  if (node.callee.type !== "Identifier") return null
  if (!/^[A-Z]\w*SDK$/.test(node.callee.name)) return null
  return node.callee.name
}

// `useXxxStore.getState()` / `useXxx.getState()` where useXxx isn't THIS store's own hook - the
// same "reach into a DIFFERENT store instead of using this store's own get()" smell, just checked
// from the store-creator side instead of the component side. Returns the other store's hook name
// (for the message), or null when it's not this shape at all, or when it IS this shape but points
// at this store's own hook (legitimate - same as calling get()).
function getOtherStoreGetStateName(node, ownStoreHookName) {
  if (node.type !== "CallExpression") return null
  if (node.callee.type !== "MemberExpression") return null
  if (node.callee.property.type !== "Identifier" || node.callee.property.name !== "getState") return null
  if (node.callee.object.type !== "Identifier") return null
  if (!/^use[A-Z]/.test(node.callee.object.name)) return null
  if (node.callee.object.name === ownStoreHookName) return null
  return node.callee.object.name
}

// Walks every function property's own body looking for the 3 AST-level signals (await, another
// store's getState(), new XxxSDK()) - stops once all 3 are found since one instance of each is
// already enough to report, same "any ONE is enough" reasoning as the header comment.
function findFunctionBodySignals(objectLiteral, ownStoreHookName) {
  const signals = { hasAwait: false, otherStoreName: null, sdkName: null }

  function walk(node) {
    if (!node || typeof node.type !== "string") return
    if (signals.hasAwait && signals.otherStoreName && signals.sdkName) return // all 3 found already

    if (node.type === "AwaitExpression") signals.hasAwait = true
    if (!signals.otherStoreName) signals.otherStoreName = getOtherStoreGetStateName(node, ownStoreHookName)
    if (!signals.sdkName) signals.sdkName = getSdkConstructionName(node)

    for (const key in node) {
      if (key === "parent") continue
      const value = node[key]
      if (Array.isArray(value)) value.forEach(walk)
      else if (value && typeof value.type === "string") walk(value)
    }
  }

  for (const property of objectLiteral.properties) {
    if (property.type !== "Property") continue
    const value = property.value
    if (property.method || isFunctionValue(value)) walk(value.body ?? value)
  }

  return signals
}

module.exports = {
  "zustand-state-require-setState": {
    meta: {
      type: "problem",
      docs: {
        description:
          "require a zustand create() store's state and setState to exist together - no store with only function properties and no state, and no setter with no matching state property",
      },
      schema: [],
      messages: {
        noStateField:
          "This zustand store's returned object has {{fnCount}} function propert{{plural}} but no real state field (every property is a function) - a store only earns create() because it holds state. Move {{fnWord}} onto a store that already owns the state {{fnPronoun}} touch{{fnVerbSuffix}} instead of keeping a store with nothing to hold.",
        setterWithNoState:
          '"{{setterName}}" is shaped like a setter but no "{{stateName}}" property exists in this store to set - a setter only earns its place next to the state it sets. Add "{{stateName}}" as a real property, or rename/remove "{{setterName}}" if it does not actually set anything.',
        hasAwait:
          '"{{store}}" uses "await" inside one of its own function properties - that\'s real async business logic, the same signal zustand-no-await-in-store already bans when a store DOES have state. Move it onto a store that already owns the state it touches instead.',
        hasOtherStoreGetState:
          '"{{store}}" calls "{{otherStore}}.getState()" inside one of its own function properties - reaching into a DIFFERENT store\'s state instead of using this store\'s own get(). Move this function onto "{{otherStore}}" itself instead of keeping it here.',
        hasSdkConstruction:
          '"{{store}}" constructs "new {{sdkName}}()" inside one of its own function properties - a zustand store creator isn\'t where an SDK method call belongs. Move this function onto a store that already owns the state it touches instead.',
      },
    },
    create(context) {
      const filename = context.filename
      if (!/\.tsx?$/.test(filename)) return {}

      return {
        Program() {
          for (const { id, call, object: objectLiteral } of getZustandStores(context.sourceCode)) {
            if (!objectLiteral?.properties.length) continue
            const loc = (id ?? call.callee).loc

            // The reverse direction of the same rule: a setter needs ITS OWN state property to
            // exist, checked whether or not this store has OTHER real state - a store can have 5
            // real fields and still have one setter with no matching field. Runs first and does
            // not skip the rest of this loop iteration below, since the two checks are independent.
            const setterWithNoState = findSetterWithNoStateName(objectLiteral)
            if (setterWithNoState) {
              context.report({
                loc,
                messageId: "setterWithNoState",
                data: setterWithNoState,
              })
            }

            if (hasRealStateProperty(objectLiteral)) continue // has real state - not signal 1's shape

            const fnCount = countFunctionProperties(objectLiteral)
            if (fnCount === 0) continue // all spreads or something unrecognized - stays silent

            const ownStoreHookName = id?.name
            const storeLabel = ownStoreHookName ?? "this store"

            const isSingle = fnCount === 1
            context.report({
              loc,
              messageId: "noStateField",
              data: {
                fnCount,
                plural: isSingle ? "y" : "ies",
                fnWord: isSingle ? "this function" : "these functions",
                fnPronoun: isSingle ? "it" : "they",
                fnVerbSuffix: isSingle ? "es" : "",
              },
            })

            // Signals 2-4 only add supporting evidence ONCE the store is already proven stateless
            // above - a store that DOES own real state calling useLoading.getState() to coordinate
            // a shared loading flag (useMetricStatsModal, useAddEAModal, ~10 others) is completely
            // normal cross-store coordination, not this smell. Only report these on a store that's
            // already been shown to hold nothing of its own.
            const signals = findFunctionBodySignals(objectLiteral, ownStoreHookName)

            if (signals.hasAwait) context.report({ loc, messageId: "hasAwait", data: { store: storeLabel } })

            if (signals.otherStoreName) {
              context.report({
                loc,
                messageId: "hasOtherStoreGetState",
                data: { store: storeLabel, otherStore: signals.otherStoreName },
              })
            }

            if (signals.sdkName) {
              context.report({ loc, messageId: "hasSdkConstruction", data: { store: storeLabel, sdkName: signals.sdkName } })
            }
          }
        },
      }
    },
  },
}
