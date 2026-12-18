"use strict"

const { getStoreHooks } = require("../utils/zustandFiles")

// A local one-line handler whose entire body is just calling a `useState` setter isn't logic -
// it can be a store method. But asking "should this become a
// brand-new store" for genuinely single-use state is exactly what zustand-no-pointless-store exists
// to catch on the other side - most of the time the honest answer is "no, useState is fine".
//
// EVERY firing needs 5+ useState pairs in the file (MIN_USE_STATES_FOR_STORE below) - whether this
// file already imports its OWN store or not. Nikita, 2026-07-26: "it's ok to have a 1-liner if it's
// not reused anywhere and it's not 5 useStates." A file's own store sitting right next to a lone
// `[isShowDropdown, setIsShowDropdown]` is proximity, not a reason to move it - the same 1-state
// case would fail zustand-no-pointless-store outright if it tried to justify a BRAND NEW store, so
// an EXISTING store next door has to clear the exact same 5-state bar a new one would need, never a
// lower one. Below 5, useState stays useState either way - only the destination in the message
// differs (fold into the existing store vs make a new one), never whether it fires at all.
//
// A second, concrete reason a lone one-liner has to stay local even past 5 states in principle:
// some state is isolated PER COMPONENT INSTANCE on purpose, not shared. TimeZonePicker.tsx mounts
// at 2+ sites (account settings + the schedule-email modal) - its own `isShowDropdown` must stay
// one flag per mounted instance. A zustand store is a single global source of truth; folding
// `isShowDropdown` into TimeZonePicker's own `useUserTimezone` store would turn "is THIS dropdown
// open" into one shared flag every mounted instance reads and toggles together - a real bug, not a
// style question. A rule that only ever sees one file at a time has no way to know how many places
// render that file's own component, so this stays a case-by-case oxlint-disable-next-line judgment
// call, not a structural exception - but it's the reason a per-instance flag should almost never be
// the thing that pushes a file over the 5-state bar in the first place.
//
// Merely importing SOME store was this rule's original bug, now moot for the >=5 gate too - a
// dropdown that imports useToast, useEnvs, or useTickets has committed to zustand for TOAST / ENVS /
// TICKETS, not for wherever its own `hover`/`isShowDropdown` belongs. Nikita, 2026-07-26: "if it
// need to create a zustand store then don't require a method just to encapsulate it into a store
// ... it's like going to the supermarket knowing you have food - doesn't make sense."
//
// Real conflict this caused before the 5-state gate applied everywhere: the rule told
// YTBgDropdown.tsx to fold isShowDropdown into useBackgroundStore, one commit after
// zustand-no-pointless-store had deleted useBackgroundImageDropdown.ts - the store that used to
// hold exactly that flag. Two rules pushing the same line of code in opposite directions.
//
// This rule needs BOTH conditions at once - 5+ useState pairs in the SAME file (the count-only
// gate, MIN_USE_STATES_FOR_STORE below), AND at least one handler that is a trivial one-liner
// calling nothing but a setter (getSingleActionExpression) - a file with 5 useState pairs where
// every handler does real multi-line work never fires, because there's no trivial handler to point
// at as "this should be a store method instead".
//
// 👎 Bad (ProductPage.tsx, 5 useState pairs - hits the count gate - AND "increaseQuantity" is a
// 1-line setter call):
//   import { useCartStore } from "./store/useCartStore"
//   const [quantity, setQuantity] = useState(1)               // pair 1
//   const [size, setSize] = useState("M")                     // pair 2
//   const [color, setColor] = useState("black")               // pair 3
//   const [giftNote, setGiftNote] = useState("")               // pair 4
//   const [isWishlisted, setIsWishlisted] = useState(false)     // pair 5 - hits the 5-state bar
//   🔻🔻🔻🔻🔻🔻🔻🔻🔻🔻🔻🔻🔻🔻🔻🔻🔻🔻🔻🔻🔻🔻🔻🔻🔻🔻🔻🔻
//   const increaseQuantity = () => setQuantity(quantity + 1)   // 1-line setter call - THIS fires
// Ask: this file already has 5 useState pairs and its own store - move all 5 into
// useCartStore and make increaseQuantity a method on it.
//
// 👍 Good (only 4 useState pairs total, even with a trivial handler): never flagged, stays useState.
//   import { useUserTimezone } from "./store/useUserTimeZone"
//   const [isShowDropdown, setIsShowDropdown] = useState(false)   // only 1 pair - under the bar
//   ▼
//   const toggleDropdown = () => setIsShowDropdown(!isShowDropdown)
//
// 👍 Good (5+ useState pairs, but every handler does real work, no trivial setter-only one-liner):
//   const [a, setA] = useState(0)
//   const [b, setB] = useState(0)
//   const [c, setC] = useState(0)
//   const [d, setD] = useState(0)
//   const [e, setE] = useState(0)
//   ▼
//   const handleSubmit = () => { validate(a, b); setC(a + b); trackEvent("submit") }

// The file's OWN store, as opposed to any store it merely reads from. A relative source ("./",
// "../") is what makes it "own" - it resolves inside this component's own folder tree, so the store
// was written for this component. An aliased source ("@/store/...", "@support/store/...",
// "@dialer/store/...") always points at a global bucket or another feature's store, which this file
// reads from rather than owns - see the header comment on why reading one proves nothing about where
// this file's own state belongs.
function isOwnStoreImportSource(source) {
  if (!source.startsWith(".")) return false
  return /(^|\/)stores?(\/|$)/i.test(source)
}

// See the create() comment where this is read - the point where loose useState pairs stop being
// "a couple of local flags" and start being a store the component wrote by hand.
const MIN_USE_STATES_FOR_STORE = 5

// The first real store hook import found in this file, kept only to point at "add it here too" in
// the report message - not used to pick a destination, that's still a per-case call.
function findFirstStoreHookImport(context) {
  for (const [name, source] of getStoreHooks(context)) {
    if (isOwnStoreImportSource(source)) return { name, source }
  }
  return null
}

function findUseStateSetters(sourceCode) {
  const stateNameBySetterName = new Map()
  for (const scope of sourceCode.scopeManager.scopes) {
    for (const variable of scope.variables) {
      for (const definition of variable.defs) {
        if (definition.type !== "Variable") continue
        const declarator = definition.node
        if (declarator.type !== "VariableDeclarator") continue
        if (declarator.id.type !== "ArrayPattern") continue
        if (declarator.id.elements.length !== 2) continue
        const [stateEl, setterEl] = declarator.id.elements
        if (!stateEl || stateEl.type !== "Identifier") continue
        if (!setterEl || setterEl.type !== "Identifier") continue
        const init = declarator.init
        if (init?.type !== "CallExpression" || init.callee.type !== "Identifier" || init.callee.name !== "useState") continue
        stateNameBySetterName.set(setterEl.name, stateEl.name)
      }
    }
  }
  return stateNameBySetterName
}

// A handler wired straight to a native DOM drag event - the browser's own event name IS the
// callback's name, so it needs a stable identity for addEventListener/removeEventListener or a JSX
// prop reference either way, and the drag interaction it tracks is virtually always private to
// whichever draggable/drop-target element owns it (useDragTabs.ts, useDragAndDropPost.ts). Not a
// case this rule should ask about - skip by name rather than asking for a disable comment on every
// drag hook in the codebase.
const SKIPPED_HANDLER_NAMES = new Set(["onDragStart", "onDragLeave"])

// The single expression a trivial handler's body reduces to - an arrow's implicit-return
// expression, a block body's lone `return <expr>`, or a block body's lone void call
// (`setIsOpen(false)`, no return value). Anything with more than one statement is real logic, not
// this rule's concern.
function getSingleActionExpression(func) {
  if (func.body.type !== "BlockStatement") return func.body
  if (func.body.body.length !== 1) return null
  const statement = func.body.body[0]
  if (statement.type === "ExpressionStatement") return statement.expression
  if (statement.type === "ReturnStatement" && statement.argument) return statement.argument
  return null
}

module.exports = {
  "zustand-require-method": {
    meta: {
      type: "suggestion",
      docs: {
        description:
          "once a file already imports a real zustand store hook, ask whether a local one-line handler that only calls a useState setter should be folded into that store as a method instead",
      },
      schema: [],
      messages: {
        askZustandMethod:
          '"{{name}}" is a one-line handler that only calls the local useState setter "{{setterName}}" - this component\'s own store ("{{storeName}}" from "{{storeSource}}") already sits right next to it, so add "{{stateName}}"/"{{name}}" to that store as a method instead of leaving it as a separate useState pair.',
        askZustandStoreForManyStates:
          'This file holds {{stateCount}} useState pairs, and "{{name}}" is a one-line handler that only calls the setter "{{setterName}}" - that much state with its own setters is a store\'s worth, even if only this file ever reads it. Move all {{stateCount}} into one store and make "{{name}}" a method on it.',
      },
    },
    create(context) {
      const sourceCode = context.sourceCode

      const stateNameBySetterName = findUseStateSetters(sourceCode)
      if (stateNameBySetterName.size === 0) return {}

      // The ONE gate for firing at all, regardless of whether this file already imports its own
      // store - see the header comment for why an existing store next door doesn't get a lower bar
      // than a brand-new one would need. Past ~5 useState pairs each with its own setter, the
      // component is hand-rolling what a store does, and one store used by this file alone still
      // reads better than 5 loose pairs. Nikita, 2026-07-26: "only exception I think if there is 5+
      // useStates then it make sense to encapsulate it into zustand store even if this zustand store
      // is used ONLY in this file." Below that bar, nothing fires - useLoadingToastTimers.ts holds 3
      // pairs (no store of its own) and TimeZonePicker.tsx holds 1 pair (own store exists) and both
      // stay silent.
      const hasManyStates = stateNameBySetterName.size >= MIN_USE_STATES_FOR_STORE
      if (!hasManyStates) return {}
      // Own store still wins as the DESTINATION in the message once the 5-state bar is cleared -
      // "add it here" beats "make a new one" when there's already a real place for it to go.
      const storeHookImport = findFirstStoreHookImport(context)

      function check(node, name) {
        if (SKIPPED_HANDLER_NAMES.has(name)) return
        const func = node.type === "FunctionDeclaration" ? node : node.init
        if (!func) return
        if (func.type !== "FunctionDeclaration" && func.type !== "ArrowFunctionExpression" && func.type !== "FunctionExpression")
          return

        const actionExpr = getSingleActionExpression(func)
        if (!actionExpr || actionExpr.type !== "CallExpression") return
        if (actionExpr.callee.type !== "Identifier") return

        const setterName = actionExpr.callee.name
        const stateName = stateNameBySetterName.get(setterName)
        if (!stateName) return

        // Its own store wins as the reason when both apply - it names a real destination, while the
        // count-based message can only say "make one".
        if (storeHookImport) {
          context.report({
            node,
            messageId: "askZustandMethod",
            data: { name, setterName, stateName, storeName: storeHookImport.name, storeSource: storeHookImport.source },
          })
          return
        }

        context.report({
          node,
          messageId: "askZustandStoreForManyStates",
          data: { name, setterName, stateCount: stateNameBySetterName.size },
        })
      }

      return {
        FunctionDeclaration(node) {
          if (node.id) check(node, node.id.name)
        },
        VariableDeclarator(node) {
          if (node.id.type !== "Identifier") return
          if (!node.init) return
          check(node, node.id.name)
        },
      }
    },
  },
}
