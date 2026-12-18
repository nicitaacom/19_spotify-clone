"use strict"

const path = require("path")

const { getZustandStores } = require("../utils/zustandStores")
const { countRealBodyLines } = require("../utils/functionBodyFingerprint")
const { filesImportingName } = require("../utils/importGraph")

// An export short enough to read in one glance is not worth being an export. Nikita (2026-07-26),
// on StepDivider - a lone <div/> with a className that got pulled into its own file because
// require-single-export-fn-file counted it as a second export: "what's the sense to export 1 line
// of code?" The same reads true for REST_SKEW_DEG = -12 and HISTORY_LEN = 60. Every one of them
// costs a file, an import line and a second file open in the editor, to say what one line already
// said where it stood.
//
// Bad (StepBadge.tsx, then split into its own StepDivider.tsx):
//   export function StepDivider() {
//     return <div className="hidden laptop:block flex-1 h-px bg-foreground/50 mx-1" />
//   }
// Good: keep it unexported next to whoever renders it, or write the <div/> inline at the call site.
//
// Bad (useRevealGlitch.ts):
//   export const REST_SKEW_DEG = -12
// Good: unexported in the file that computes with it; the one component that also needs it reads it
// from the hook's return value instead.
//
// 7 lines is the cutoff: a 5-field type, a 3-key const object and a one-return component all land
// under it, while a real function with branches, a hook, or a component taking props does not.
// Counted on the BODY only - see bodyLineCount below - so a long single-line const still counts as 1.
//
// This rule says "should this be exported at all"; require-single-export-fn-file says "should this
// share a file with something else". A short second export trips both, and this one's answer wins -
// splitting it into its own file is exactly the move that makes a pointless export permanent.
// A short export ALONE in its own file is the worst case, not an exception. Nikita (2026-07-26),
// after StepDivider.tsx was created and this rule stayed quiet about it: "does not get warned by
// Oxlint but I expect that this will be warned". Being the file's only export is what makes the
// whole file pointless - a path segment and an import line existing to hold one line of code.
const MAX_POINTLESS_LINES = 7

// Next.js reads these off a route/page module itself - their length says nothing about them, and
// dropping the keyword changes how the route runs. Listed are the ones this repo actually uses
// (app/api/**/route.ts) plus the page-level ones; add a name here if a new segment option shows up.
const FRAMEWORK_EXPORTS = new Set([
  "dynamic",
  "revalidate",
  "runtime",
  "maxDuration",
  "preferredRegion",
  "metadata",
  "generateMetadata",
  "generateStaticParams",
  "viewport",
  // the HTTP method handlers Next.js reads off a route.ts - same deal as the segment options above,
  // the name IS the contract and a 5-line POST is still the whole reason the route file exists.
  // They only escaped before because counting the signature + closing brace pushed them past 7.
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
])

// The same two carve-outs require-single-export-fn-file's own header already names: "a component
// (which may co-export its own Props type) or a consts/types file (which legitimately groups
// several related values)". A types/ file is a list by design - every entry in
// app/widgets/Notifications/types/NotificationsConfig.ts is one short line, and that IS the file.
// Same for ButtonProps sitting next to Button. Sampling caught both (124 hits over 43 files were
// almost entirely these two shapes), so they never reach the length test at all.
// Nikita (2026-07-27): "ignore libs and utils folders". These were already skipped at app/utils and
// app/libs (see ROOT_SKIPPED_BUCKETS below), but the same reasoning holds at any depth - a nested
// utils/ or libs/ folder holds the same shape, one small shared helper or client per file, written
// short on purpose. app/(dnc)/dnc/utils/jitter.ts is 3 lines and 14 files read it; that IS the file.
//
// consts/const is NOT in this set - see SINGLE_ITEM_CONSTS_BUCKETS below. A consts file holding
// several related values (app/consts/schedules.ts) is the same list-by-design shape as types/, but
// a consts file holding exactly one value is not a list at all - it is one export, same as any
// other, and belongs in the same length/importer test everything else gets.
const GROUPING_BUCKETS = new Set(["types", "interfaces", "ts", "utils", "libs"])

// Nikita, on app/consts/prodCheckEveryDays.ts (one PROD_CHECK_EVERY_DAYS const, one importer:
// app/api/webhooks/check-envs/route.ts): a consts/ file earns the list carve-out above by actually
// BEING a list - app/consts/schedules.ts groups several related values, and that IS the file. A
// consts/ file with exactly one export was never that shape; wholesale-skipping the whole bucket
// hid this case the same way it was meant to protect schedules.ts. Gated on export COUNT, not file
// length, so a still-short single-value file (PROD_CHECK_EVERY_DAYS is 1 line) reaches the normal
// length + importer test below instead of being waved through unread.
const SINGLE_ITEM_CONSTS_BUCKETS = new Set(["consts", "const"])

// Nikita (2026-07-27), after 60 of 72 remaining hits turned out to have 2+ files importing them:
// "no-pointless-export should be more specific - if 2+ files imports short type then it make sense,
// but if this is small 3-5 lines type/interface export just only for 1 file then it should warn to
// inline this type".
//
// Length alone was the wrong test. `support` (app/(routes)/support/libs/support.ts) is one line and
// 128 files import it - the strongest export in the repo, and the rule called it pointless. What
// decides it is how many files actually name the export:
//   2+  -> keep the export. Inlining it would copy the same value into every one of them.
//   1   -> inline it into that one file. The export exists to cross a boundary only one file reads.
//   0   -> drop the export keyword. Nothing outside reads it at all.
const MIN_IMPORTERS_WORTH_EXPORTING = 2

// The file's OWN code counts as a reader too. flattenNode runs inside parseMetricTree.ts and is also
// read by MetricStatsModal.tsx - "move it into that file" has nowhere to move to, since the declaring
// file still calls it, so it lands at 2 real readers and keeps the keyword. Counted off the token
// stream so a mention in a comment or a JSDoc line isn't mistaken for a call.
function isReferencedInOwnFile(name, sourceCode) {
  let seen = 0
  for (const token of sourceCode.ast.tokens) {
    if (!["Identifier", "JSXIdentifier"].includes(token.type) || token.value !== name) continue
    seen += 1
    if (seen > 1) return true
  }
  return false
}

// Nikita (2026-07-26), reading the importer counts: "The reused end of the list is almost all
// stores. so right now add this to an exceptions as well as app/ts app/libs app/utils". These four
// hold things that are short BY SHAPE and reused everywhere, so length says nothing about them:
//   - a zustand store is create(...) with a value and its setter - 4 lines whatever it holds, and
//     useUserTimezone (app/widgets/TimezonePicker/store/useUserTimeZone.ts) is exactly that with 33
//     importers. A store that really isn't worth its file is zustand-no-pointless-store's own call,
//     made on real importer counts rather than on line count, so this rule stays out of it entirely.
//   - app/libs holds one shared client per file (app/libs/redis.ts is 1 line, 28 importers)
//   - app/utils holds one small shared helper per file (formatTime 9 importers, formatDate 7)
//   - app/ts is types, same reason the types/ bucket above is skipped
const ROOT_SKIPPED_BUCKETS = new Set(["ts", "libs", "utils"])

// proxy.ts's own "proxy" and "config" are read by Next.js the same way a route's segment options
// are - the file exists to export exactly those two, and neither name means anything elsewhere, so
// the file is skipped whole rather than adding "config" to the list above. middleware.ts is the
// same file under its old name: next 16.2 prints "The middleware file convention is deprecated,
// please use proxy instead" and still runs it, so both names stay matched here.
function isNextMiddlewareFile(filename) {
  return /(^|[\\/])(middleware|proxy)\.tsx?$/.test(filename)
}

// A "use server" file exists to be imported from client code - Next.js turns each of its exports into
// its own request endpoint, so the export keyword IS the file, and dropping it changes a server action
// into an unreachable local function. Same reason route.ts's GET/POST sit in FRAMEWORK_EXPORTS above:
// the framework reads the exports off the module, so length says nothing about them. Every one of
// these is an async fn whose body is a few supabase/redis calls - 76 of the 193 hits before this
// check, and not one of them had a fix that keeps the app running.
// Nikita (2026-07-26), seeing `export const OT_VERSION = "0.6.18"` warn: "Oxlint no-pointless-export
// should ignore versions folder". Everything under versions/ is a HISTORICAL RECORD, not code someone
// is meant to tidy - each v.0.x.x/ folder holds one migration step that already ran on real
// environments, and OT_VERSION is the single number the whole update chain compares against. Their
// bodies are 1-7 lines because a migration step IS small, not because it was written carelessly, and
// collapsing 9 of them into versionHelpers.ts would erase which version each step belonged to.
function sitsInVersionsFolder(filename) {
  return filename.split(path.sep).includes("versions")
}

function isUseServerFile(ast) {
  for (const statement of ast.body) {
    if (statement.type !== "ExpressionStatement") break
    const directive =
      statement.directive ?? (statement.expression.type === "Literal" ? statement.expression.value : null)
    if (directive === "use server") return true
  }
  return false
}

function sitsInGroupingBucket(filename) {
  const segments = filename.split(path.sep)
  if (segments.some(segment => GROUPING_BUCKETS.has(segment))) return true

  const appIndex = segments.lastIndexOf("app")
  return appIndex !== -1 && ROOT_SKIPPED_BUCKETS.has(segments[appIndex + 1])
}

function sitsInSingleItemConstsBucket(filename) {
  const segments = filename.split(path.sep)
  return segments.some(segment => SINGLE_ITEM_CONSTS_BUCKETS.has(segment))
}

// How many top-level `export`s the file actually declares - the same shapes the main report loop
// below walks (a `export const`'s declarators, a `export function`/`type`/`interface`'s own id).
// 2+ means the file is a real list (schedules.ts) and keeps the grouping-bucket carve-out; exactly 1
// means it is a single value like any other and falls through to the normal length/importer test.
function countTopLevelExports(programNode) {
  let count = 0
  for (const statement of programNode.body) {
    if (statement.type !== "ExportNamedDeclaration" || !statement.declaration) continue
    const declaration = statement.declaration
    if (declaration.type === "TSDeclareFunction") continue

    if (declaration.type === "VariableDeclaration") {
      count += declaration.declarations.filter(declarator => declarator.id.type === "Identifier").length
      continue
    }
    if (declaration.id?.type === "Identifier") count += 1
  }
  return count
}

function isOwnPropsType(name, basenameNoExt) {
  return name === `${basenameNoExt}Props` || name === `I${basenameNoExt}Props` || name === `T${basenameNoExt}Props`
}

// A `useXxx` export inside its own useXxx.ts is no-tiny-hook-file's call, not this rule's - that rule
// asks the same question with the same 7-real-line bar and already holds the documented exceptions
// (a *Handlers hook whatever its size, a small hook called from 4 unrelated files like
// useSelectedTicket.ts). Same split the header above describes for a store and
// zustand-no-pointless-store. Anything else a hook file co-exports - a type, a const - is still this
// rule's business.
function isOwnHookExport(name, basenameNoExt) {
  return name === basenameNoExt && /^use[A-Z]/.test(basenameNoExt)
}

// The `{ ... }` whose interior holds the real code - a function/class body, an arrow fn's block body,
// an interface's member list or a type alias's object literal type. Null when the declaration has no
// such block (a 1-line const, a union type alias, an arrow fn returning one expression), and then the
// declaration IS its own body and gets measured whole.
function bodyBlockOf(node) {
  if (node.type === "FunctionDeclaration" || node.type === "ClassDeclaration") return node.body
  if (node.type === "TSInterfaceDeclaration") return node.body
  if (node.type === "TSTypeAliasDeclaration") {
    return node.typeAnnotation?.type === "TSTypeLiteral" ? node.typeAnnotation : null
  }
  if (node.type === "VariableDeclarator") {
    const init = node.init
    if (!init) return null
    const isFn = init.type === "ArrowFunctionExpression" || init.type === "FunctionExpression"
    return isFn && init.body.type === "BlockStatement" ? init.body : null
  }
  return null
}

// Nikita (2026-07-26), on app/api/publish/getSocialCallbackUrl.ts being reported as 7 lines: "I think
// calculations is wrong because I calculate function body only", "without new lines and commented
// lines". The old count spanned the whole declaration, so `export function getSocialCallbackUrl(...) {`
// and its closing `}` each counted as a line worth opening a second file for - every function has both,
// so neither says anything about the export. What decides it is the code INSIDE, and blank lines and
// comment-only lines aren't code either.
//
// getSocialCallbackUrl: declaration lines 5-11 = 7 the old way, body lines 6-10 = 5 the new way.
function bodyLineCount(node, sourceCode) {
  const block = bodyBlockOf(node)
  // no block of its own - the declaration IS its value (a 1-line const, a union type alias, an arrow
  // fn returning one expression), so it gets measured whole and a long single-line const stays 1
  if (!block) return node.loc.end.line - node.loc.start.line + 1
  return countRealBodyLines(sourceCode, block)
}


module.exports = {
  "no-pointless-export": {
    meta: {
      type: "suggestion",
      docs: {
        description: "an export whose body is 7 code lines or shorter isn't worth exporting - keep it where it's used",
      },
      schema: [],
      messages: {
        pointlessExport:
          '"{{name}}" is {{lineCount}} lines long and no other file imports it - too short to be worth exporting. Drop the "export" and keep it next to the code that uses it, inline it at the call site, or let whoever needs it read it from the hook/component that already returns it. An export earns its keyword by having a body worth opening a second file for.',
        inlineIntoOneImporter:
          '"{{name}}" is {{lineCount}} lines long and exactly one file imports it ({{importer}}) - move it into that file and drop the "export". An export this short earns its keyword by being read from 2+ files; crossing a file boundary for one reader costs an import line and a second file open to say what fits where it is used.',
      },
    },
    create(context) {
      return {
        Program(node) {
          if (getZustandStores(context.sourceCode).length > 0) return

          const filename = context.filename ?? context.getFilename()
          if (sitsInGroupingBucket(filename) || isNextMiddlewareFile(filename)) return
          if (sitsInVersionsFolder(filename)) return
          if (isUseServerFile(node)) return
          if (sitsInSingleItemConstsBucket(filename) && countTopLevelExports(node) > 1) return
          const basenameNoExt = filename.split(path.sep).pop().replace(/\.tsx?$/, "")

          const root = context.cwd
          const sourceCode = context.sourceCode ?? context.getSourceCode()

          // one shared decision for both declaration shapes below (a `export const`'s declarator and
          // a `export function`/`type`/`interface`'s own id) - same carve-outs, same length test, same
          // importer count, so they only differ in which node holds the name
          function reportIfPointless(nameNode, valueNode) {
            const name = nameNode.name
            if (FRAMEWORK_EXPORTS.has(name)) return
            if (isOwnPropsType(name, basenameNoExt)) return
            if (isOwnHookExport(name, basenameNoExt)) return

            const lineCount = bodyLineCount(valueNode, sourceCode)
            if (lineCount > MAX_POINTLESS_LINES) return

            const importers = filesImportingName(root, filename, name)
            const readerCount = importers.length + (isReferencedInOwnFile(name, sourceCode) ? 1 : 0)
            if (readerCount >= MIN_IMPORTERS_WORTH_EXPORTING) return

            if (importers.length === 1) {
              context.report({
                node: nameNode,
                messageId: "inlineIntoOneImporter",
                data: { name, lineCount, importer: path.relative(root, importers[0]) },
              })
              return
            }
            context.report({ node: nameNode, messageId: "pointlessExport", data: { name, lineCount } })
          }

          for (const statement of sourceCode.ast.body) {
            if (statement.type !== "ExportNamedDeclaration" || !statement.declaration) continue
            const declaration = statement.declaration
            // a TS overload signature is declare-only - the real implementation below it shares the
            // name and gets measured on its own, so counting this too would report the same export twice
            if (declaration.type === "TSDeclareFunction") continue

            if (declaration.type === "VariableDeclaration") {
              for (const declarator of declaration.declarations) {
                if (declarator.id.type !== "Identifier") continue
                reportIfPointless(declarator.id, declarator)
              }
              continue
            }

            if (declaration.id?.type !== "Identifier") continue
            reportIfPointless(declaration.id, declaration)
          }
        },
      }
    },
  },
}
