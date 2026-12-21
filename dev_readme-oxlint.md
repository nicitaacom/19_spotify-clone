# Oxlint

Run `pnpm lint` from the repository root. [`.oxlintrc.json`](./.oxlintrc.json) selects
**152 rules** across the project. Oxlint provides 66 of them, the local plugin
provides 72 and the React Compiler plugin provides 14. A rule can report many
warnings or none at all.

- **Local rules** • [utils](#utils) · [obvious](#obvious) · [zustand](#zustand) · [components and hooks](#components-and-hooks) · [errors and responses](#errors-and-responses) · [environment](#environment) · [project structure](#project-structure)
- **Language and framework rules** • [JavaScript and TypeScript](#javascript-and-typescript) · [React and JSX](#react-and-jsx) · [React Compiler](#react-compiler) · [accessibility](#accessibility) · [Next.js](#nextjs)
- **Workflow** • [Run Oxlint](#run-oxlint) · [Count warnings](#count-warnings) · [VS Code](#vs-code) · [Change a rule](#change-a-rule) · [Troubleshooting](#troubleshooting) · [Review notes](#review-notes)

## Run Oxlint

| Goal | Command |
| --- | --- |
| Install the versions in the lockfile | `pnpm install --frozen-lockfile` |
| Run the project check | `pnpm lint` |
| Inspect one file | `pnpm exec oxlint --no-ignore=vcs components/EditSongModal.tsx` |
| Inspect the configuration | `pnpm exec oxlint --print-config` |
| Check which files Oxlint sees | `pnpm exec oxlint --no-ignore=vcs --debug files` |

The [lint script](./package.json) runs `oxlint --no-ignore=vcs --max-warnings 0`.
It exits with a failure if it finds even one warning. The single-file command prints
the same diagnostics without the warning limit. Run `pnpm build` separately to build the app.

`--no-ignore=vcs` lets Oxlint check source files even when Git ignores them. The
exclusions in `ignorePatterns` still apply, including build output and `oxlint-rules/`.
The plugin files load through `jsPlugins` even though Oxlint skips them as lint targets.

## Count warnings

This prints one line per rule with warnings, lowest count first. It reads the JSON
from Oxlint directly so the output of the package script stays out of the report.

```sh
pnpm exec oxlint --no-ignore=vcs --format json | node -e '
  const { diagnostics } = JSON.parse(require("node:fs").readFileSync(0, "utf8"))
  const counts = new Map()
  for (const { severity, code } of diagnostics) {
    if (severity !== "warning") continue
    const rule = code ?? "(no rule ID)"
    counts.set(rule, (counts.get(rule) ?? 0) + 1)
  }
  const rows = [...counts].sort(([a, x], [b, y]) => x - y || a.localeCompare(b))
  for (const [rule, count] of rows) console.log(count, rule)
  console.log("Total warnings", rows.reduce((sum, [, count]) => sum + count, 0))
'
```

For example, `4 local-rules(no-pointless-prop)` means four occurrences of
`local-rules/no-pointless-prop`. Use the slash form in the config. Run `pnpm lint`
to check errors too. When comparing two versions of a rule, compare the affected
files and lines as well as the totals. A missed warning and a new one can cancel out.

## VS Code

1. Open the folder containing `.oxlintrc.json` and install the [Oxc extension](https://marketplace.visualstudio.com/items?itemName=oxc.oxc-vscode).
2. Oxc finds the local Oxlint executable in `node_modules/.bin`. The [workspace settings](./.vscode/settings.json)
   load `.oxlintrc.json` and run Oxlint as you type. Warnings have a light amber background.
   TypeScript React files also have validation marks enabled.
3. Compare a saved file with the single-file command. Check that the warning starts
   on the same line in the editor and terminal.
4. After adding or renaming local rules, run **Oxc: Restart oxlint Server** from the Command Palette.
   The running server can reload the configuration while still using the previous plugin.
   If **Output → Oxc (Lint)** says a rule is missing from `local-rules`, check the
   [registry](./oxlint-rules/index.js) and restart the server to load the new exports.

## utils

[`oxlint-rules/utils/`](./oxlint-rules/utils/) holds helpers. They have no severity
and never need a rule entry in `.oxlintrc.json`.

| Helper | Responsibility |
| --- | --- |
| [`componentFunctions.js`](./oxlint-rules/utils/componentFunctions.js) | Find function and component names, recognize React wrappers and walk a function body. |
| [`mainExportLoc.js`](./oxlint-rules/utils/mainExportLoc.js) | Locate the main export line for `check-importers` and `hook-naming-convention`. |
| [`isComponentFile.js`](./oxlint-rules/utils/isComponentFile.js) | Check for a capitalized `.tsx` filename and signs of JSX in the file. |
| [`lineWidth.js`](./oxlint-rules/utils/lineWidth.js) | Preserve indentation, including tabs, when a fix moves code. |
| [`functionBodyFingerprint.js`](./oxlint-rules/utils/functionBodyFingerprint.js) | Count nonblank lines in an exported function body. |
| [`duplicateNameSignals.js`](./oxlint-rules/utils/duplicateNameSignals.js) | Compare names when identifying similar functions. |
| [`importGraph.js`](./oxlint-rules/utils/importGraph.js) | Use the TypeScript parser to resolve named readers, aliases, namespace access and re-exports from the source index. |
| [`findRepoRoot.js`](./oxlint-rules/utils/findRepoRoot.js) | Find the closest project with `package.json` or `.git` inside the lint workspace. |
| [`envFiles.js`](./oxlint-rules/utils/envFiles.js) | Read example keys and locate declarations in the current `ProcessEnv` buffer or saved file. |
| [`zustandStores.js`](./oxlint-rules/utils/zustandStores.js) | Resolve store factories, middleware, named creators, returned objects and TypeScript declarations in the current file. |
| [`zustandFiles.js`](./oxlint-rules/utils/zustandFiles.js) | Identify imported store hooks and find other source files that use a store. |
| [`messages.js`](./oxlint-rules/utils/messages.js) | Format suggestions and paths in rule messages. |

Keep a helper in its rule until another module needs the same behavior.

## obvious

The [obvious folder](./oxlint-rules/obvious/) contains **23 rules**. Most run on
JavaScript and TypeScript, including JSX. The JSX handler check runs on `.ts` and
`.tsx`. Image and package checks run once on `next.config.js`.

| Rule | Level | What it checks |
| --- | --- | --- |
| [`local-rules/commented-lines-steps-order`](./oxlint-rules/obvious/commented-lines-steps-order.js) | warn | Step comments use consecutive numbers, a dot and a description. `// 1. Start` followed by `// 3) Save` raises two findings. A new `1.` restarts the count. |
| [`local-rules/no-call-result-call`](./oxlint-rules/obvious/no-call-result-call.js) | error | Name a returned function before calling it. `getHandler()(id)` fails. `client.fetch().json()` and `create<State>()(creator)` pass. |
| [`local-rules/no-double-spaces-in-commented-line`](./oxlint-rules/obvious/no-double-spaces-in-commented-line.js) | warn | An isolated comment has consecutive spaces inside its text. Leading indentation and multi-line groups can keep their alignment. |
| [`local-rules/no-empty-hooks`](./oxlint-rules/obvious/no-empty-hooks.js) | warn | A function or variable named like `useSearch` has an empty function body. |
| [`local-rules/no-empty-set-cookie`](./oxlint-rules/obvious/no-empty-set-cookie.js) | warn | `setCookie(name, "")` clears a value implicitly. Use the deletion helper with matching cookie options. |
| [`local-rules/no-export-const-classname`](./oxlint-rules/obvious/no-export-const-classname.js) | warn | A `.tsx` variable holds a string of utility classes or a conditional choosing between two class lists. |
| [`local-rules/no-filename-header-comment`](./oxlint-rules/obvious/no-filename-header-comment.js) | warn | A line comment contains just a file path such as `// components/Example.tsx`. |
| [`local-rules/no-impure-call-in-attr`](./oxlint-rules/obvious/no-impure-call-in-attr.js) | warn | A JSX attribute gets a fresh value from a call such as `Date.now()` or `Math.random()` during render. Keys have their own rule. |
| [`local-rules/no-plural-hedge`](./oxlint-rules/obvious/no-plural-hedge.js) | warn | User-facing strings, templates and JSX text use `item(s)` or `box(es)` instead of choosing a word from the count. |
| [`local-rules/no-pointless-export`](./oxlint-rules/obvious/no-pointless-export.js) | warn | A named export of seven code lines or fewer has fewer than two readers. The declaring file can count as a reader. Check framework exports, shared types and store definitions before moving anything. |
| [`local-rules/no-pointless-try-catch`](./oxlint-rules/obvious/no-pointless-try-catch.js) | warn | A catch block is empty without an explanation, or only throws the same error again. |
| [`local-rules/no-random-jsx-key`](./oxlint-rules/obvious/no-random-jsx-key.js) | warn | A JSX key uses a random ID directly or through a variable. Use a stable identifier from the item. |
| [`local-rules/no-repeated-error-message`](./oxlint-rules/obvious/no-repeated-error-message.js) | warn | One catch block repeats the same conditional expression to obtain the error message. Compute it once. |
| [`local-rules/no-rethrow-in-catch`](./oxlint-rules/obvious/no-rethrow-in-catch.js) | warn | A catch block rebuilds an error from the caught value and loses the original stack. |
| [`local-rules/no-short-component-name`](./oxlint-rules/obvious/no-short-component-name.js) | warn | A function component has a name shorter than three characters. |
| [`local-rules/no-type-export-in-srv-or-clnt-comp`](./oxlint-rules/obvious/no-type-export-in-srv-or-clnt-comp.js) | warn | A component, server action or store exports a type or interface. A component can export its own props. |
| [`local-rules/no-unused-dependencies`](./oxlint-rules/obvious/no-unused-dependencies.js) | warn | A declared package has no detected use in code, configuration, scripts or workflows. Check deployment and peer dependencies before removal. |
| [`local-rules/no-unused-images`](./oxlint-rules/obvious/no-unused-images.js) | warn | A PNG, JPEG or WebP has no detected reference in Markdown, code or CSS. Check dynamic URLs before deleting any file. |
| [`local-rules/no-unused-underscore-destructure`](./oxlint-rules/obvious/no-unused-underscore-destructure.js) | warn | An object property renamed with an underscore is never read. A rest pattern can deliberately omit fields. |
| [`local-rules/no-void-only-jsx-handler`](./oxlint-rules/obvious/no-void-only-jsx-handler.js) | error | A JSX event handler uses `void save()` directly. A nested callback has its own scope. |
| [`local-rules/prefer-early-return`](./oxlint-rules/obvious/prefer-early-return.js) | warn | A function ends with an `if` without an `else` whose body spans more than five lines. Prefer a guard clause. |
| [`local-rules/prefer-jsx-string-attribute`](./oxlint-rules/obvious/prefer-jsx-string-attribute.js) | warn | A static JSX string has redundant braces or a single `twMerge` argument. Prefer `title="Save"`. |
| [`local-rules/require-new-lines`](./oxlint-rules/obvious/require-new-lines.js) | warn | Separate multi-line sections with blank lines, split packed statements and expand records in multi-line lists. |

### Related conditions

| Rule | Level | What it checks |
| --- | --- | --- |
| [`local-rules/no-fn-call-in-condition`](./oxlint-rules/no-fn-call-in-condition.js) | warn | A call result is compared in a logical expression or a ternary test, or a value is compared with `!== true` or `!== false`. |
| [`local-rules/no-complex-nested-conditions`](./oxlint-rules/no-complex-nested-conditions.js) | warn | Three or more ternaries are nested outside JSX. A function argument starts a separate expression. |

When extracting a condition, keep calls that depend on a guard **after** the guard.

### Checks that need more than a syntax pattern

A GritQL pattern alone cannot replace these checks. Oxlint runs the JavaScript
visitors in the local plugin, so developers only need the packages in the lockfile.

- **Comments** • `commented-lines-steps-order` reads `context.sourceCode.getAllComments()`
  in source order. It reports at the comment itself. Try `// 1. Start` followed by
  `// 3) Save`. Expect one warning for the gap and one for the separator on the second
  line. A string containing the same text must pass.
- **Other files** • `check-importers` compares the owner of an exported declaration
  with the features that import it. For example, put a helper in the hooks folder
  of one route and import it only from a sibling route. Lint the exporting file.
  Expect a finding at the export with the other owner in the message.
- **Reader counts** • `no-pointless-export` follows named imports through aliases,
  index files and re-exports. Two distinct files importing the same short export
  through different paths should keep it quiet. A comment mentioning its name
  never counts. Computed module paths can still need manual review.
- **Hook options** • `inline-hook-dependencies` reads a file's `additionalHooks`
  comment. A named custom effect such as `useTrace(() => log(count), [])`
  should flag the empty dependency list when the comment includes `useTrace`.
  The built-in rule checks standard hooks. Use the config for shared options.
- **Files outside the parser** • Dependency checks inspect the manifest. The
  image check looks for references in source and documentation, including
  URL-encoded paths, template paths and CSS URLs. It reports the image path
  on `next.config.js`. Generated output, symlinks and private files are skipped.

For a new rule, check a positive case and a similar case that should pass. Compare
rule IDs, severity, filename and line. If a count falls, inspect the missing location
before accepting the change. Save all related files before checking imports. After
moving files, use a fresh CLI run to rebuild the index and restart the editor server
if it still shows the previous paths.

## zustand

The **24 Zustand rules** and the general [hook naming rule](#components-and-hooks)
run at `warn` on `.ts` and `.tsx` files. To compare a store module and a custom
hook that creates its own store, run the following command.

```sh
pnpm exec oxlint --no-ignore=vcs store/usePlayer.ts 'app/(site)/my-songs/store/useMySongs.ts'
```

### Store definitions

| Rule | Level | What it checks |
| --- | --- | --- |
| [`local-rules/zustand-no-in-hooks-folder`](./oxlint-rules/zustand/zustand-no-in-hooks-folder.js) | warn | A file directly under `hooks/` creates a Zustand store. Move the definition to `store/` and update its imports. |
| [`local-rules/zustand-file-starts-with-use`](./oxlint-rules/zustand/zustand-file-starts-with-use.js) | warn | Define stores in a `.ts` file whose name starts with `use` and a capital letter, such as `useMySongs.ts`. The first `create` or `createStore` call in a misnamed file or any `.tsx` file gets one warning, even inside a function. Reading a store with `useStore` is allowed. |
| [`local-rules/no-zustand-in-custom-hook`](./oxlint-rules/zustand/no-zustand-in-custom-hook.js) | warn | Warns on the hook name when it only returns the entire store, including `return useStore(store)` and `return usePlayer()`. Moving the factory to a different file still leaves the wrapper. In other hooks, the rule highlights `create` or `createStore`, including nested callbacks and local factories called directly or passed to `useState`, `useMemo` or `useReducer`. |
| [`local-rules/zustand-store-export-matches-filename`](./oxlint-rules/zustand/zustand-store-export-matches-filename.js) | warn | An exported store name differs from the filename. An `index` file can export several names. |
| [`local-rules/zustand-creator-name-matches-store`](./oxlint-rules/zustand/zustand-creator-name-matches-store.js) | warn | A named creator differs from its hook name with `use` removed. For example, `useVolumeStore` expects `volumeStore`. |
| [`local-rules/zustand-extract-set-type`](./oxlint-rules/zustand/zustand-extract-set-type.js) | warn | A named function with `set` as its first parameter declares inline function types for its first two parameters. Extract `SetState` and `GetState`. |
| [`local-rules/zustand-no-await-in-store`](./oxlint-rules/zustand/zustand-no-await-in-store.js) | warn | An `async` function or `await` appears inside a creator whose first parameter is named `set`. Keep async work in a hook. |
| [`local-rules/zustand-no-pointless-store`](./oxlint-rules/zustand/zustand-no-pointless-store.js) | warn | A small exported store has one apparent consumer or holds just one value. Check persistence and state lifetime before moving it. |
| [`local-rules/zustand-require-method`](./oxlint-rules/zustand/zustand-require-method.js) | warn | A file with at least five `useState` pairs has a handler that only calls a setter. Check whether each component instance needs its own state. |

A module-level store such as `export const usePlayer = create(init)` is allowed.
Read it directly where it is used. A hook can derive a value from the store or
check that a provider exists. A hook like `useMySongs` that initializes a store
and returns `useStore(store)` gets one warning on `useMySongs`, even when
`createMySongsStore` is imported. To keep a separate store per mount, define the
factory in a store module and initialize it once in the component or provider.

### Reading a store

| Rule | Level | What it checks |
| --- | --- | --- |
| [`local-rules/zustand-no-selector`](./oxlint-rules/zustand/zustand-no-selector.js) | warn | A hook receives an inline selector such as `usePlayer(state => state.activeId)`. The project convention uses destructuring. A disable comment naming this rule also triggers a warning. |
| [`local-rules/zustand-destructure`](./oxlint-rules/zustand/zustand-destructure.js) | warn | A property or method is read directly from `usePlayer().field` or `usePlayer()?.field`. Destructure the field by name. |
| [`local-rules/zustand-no-top-level-getstate-in-hook`](./oxlint-rules/zustand/zustand-no-top-level-getstate-in-hook.js) | warn | A hook reads a snapshot directly in its body. Use a subscription when a change should trigger a render. |
| [`local-rules/zustand-read-in-handler`](./oxlint-rules/zustand/zustand-read-in-handler.js) | warn | A subscription is used only by handlers or effects, or the whole store appears in a dependency list. Check whether the handler can read the value when it runs. |
| [`local-rules/zustand-no-value-in-callback-deps`](./oxlint-rules/zustand/zustand-no-value-in-callback-deps.js) | warn | A destructured store value appears only in a `useCallback` and its dependencies. Check whether the callback can read the latest value directly. |
| [`local-rules/no-zustand-get-state-in-condition`](./oxlint-rules/zustand/no-zustand-get-state-in-condition.js) | warn | A direct `.getState()` call appears in an `if`, `else`, `switch` or ternary, including inside a branch. This check matches the method name and skips nested callbacks. |

### Updating state

| Rule | Level | What it checks |
| --- | --- | --- |
| [`local-rules/zustand-state-require-setState`](./oxlint-rules/zustand/zustand-state-require-setState.js) | warn | A store contains only methods, or a setter writes to a field the store never declares. The rule skips keys it cannot determine. |
| [`local-rules/zustand-state-setter-pairing`](./oxlint-rules/zustand/zustand-state-setter-pairing.js) | warn | A state field and its setter are separated, or a blank line is missing after a pair. The check covers the returned object and the local state type. |
| [`local-rules/zustand-prefer-inline-setter`](./oxlint-rules/zustand/zustand-prefer-inline-setter.js) | warn | A multiline method has one statement that fits on one line within 130 characters. Comments and nested multi-statement blocks keep the block intact. |
| [`local-rules/zustand-no-set-own-value`](./oxlint-rules/zustand/zustand-no-set-own-value.js) | warn | An effect passes a field's current value back to its own setter, directly or through a helper. |
| [`local-rules/zustand-set-literal-needs-check`](./oxlint-rules/zustand/zustand-set-literal-needs-check.js) | warn | A store setter receives a fixed value without first checking the field. The rule skips setters called with different values in the same function. |

### Persistence

| Rule | Level | What it checks |
| --- | --- | --- |
| [`local-rules/zustand-localstorage`](./oxlint-rules/zustand/zustand-localstorage.js) | warn | Code calls `localStorage.getItem` or `localStorage.setItem` directly. Review whether the value belongs in a persisted store. |
| [`local-rules/zustand-persist-name`](./oxlint-rules/zustand/zustand-persist-name.js) | warn | The literal `name` supplied to `persist` differs from the named creator. Changing the key can make existing browser data inaccessible. |
| [`local-rules/zustand-persist-named-store`](./oxlint-rules/zustand/zustand-persist-named-store.js) | warn | The first argument to `persist` is an inline store definition. A named creator or a callback that calls one is allowed. |
| [`local-rules/zustand-persist-if-one-device`](./oxlint-rules/zustand/zustand-persist-if-one-device.js) | warn | A `use…Store` file persists fields written by a `useSet…` hook or an imported `…Fn` helper. Review which fields should stay on one device. |

[`local-rules/hook-naming-convention`](./oxlint-rules/hook-naming-convention.js)
checks the filename of a Zustand `create` or `createStore` definition.
`zustand-store-export-matches-filename` checks the exported hook against that filename.

| Store definition | Filename | Exported hook |
| --- | --- | --- |
| With `persist(...)` or `persistIfOneDeviceFn(...)` | `useVolumeStore.ts` | `useVolumeStore` |
| Without persistence | `useVolume.ts` | `useVolume` |

The rule follows middleware wrappers and aliased imports. A comment mentioning
`persist()` or a hook that only reads an existing store does not trigger it.
When renaming a persisted store, check the storage key separately to preserve saved data.

### Example of a conditional read

Oxlint flags the store read in this condition.

```ts
function handlePlay() {
  if (usePlayer.getState().isPlaying) return
  play()
}
```

Read the store just before the condition. Keep the read inside the handler so
it sees the value at click time.

```ts
function handlePlay() {
  const { isPlaying } = usePlayer.getState()
  if (isPlaying) return
  play()
}
```

If a branch needs the value only after an asynchronous operation, keep the read
after that operation. Use a store subscription for values that drive rendering.

## components and hooks

| Rule | Level | What it checks |
| --- | --- | --- |
| [`local-rules/no-component-factory`](./oxlint-rules/no-component-factory.js) | warn | A function manufactures and returns a component. Define the component once and pass it props. The rule exempts hooks. |
| [`local-rules/no-effect-in-large-component`](./oxlint-rules/no-effect-in-large-component.js) | warn | A component file has at least 100 lines and a direct `useEffect` or `useLayoutEffect` spans more than seven lines. Widget files and listed exceptions are skipped. |
| [`local-rules/no-endless-consts-fns-blob`](./oxlint-rules/no-endless-consts-fns-blob.js) | warn | A component declares more than ten local variables and named functions at the top of its body. The warning marks the first declaration over the limit. |
| [`local-rules/no-pointless-prop`](./oxlint-rules/no-pointless-prop.js) | warn | A derived `const` has one read as an argument to a local hook. Pass the original inputs and compute the value in the hook. |
| [`local-rules/use-smth-hook`](./oxlint-rules/use-smth-hook.js) | warn | A component defines an async handler, or an effect logs or loads data and sets state. Also checks the `useSet…` name for hooks that set state in an effect and return `isSkeleton`. |
| [`local-rules/hook-naming-convention`](./oxlint-rules/hook-naming-convention.js) | warn | Checks the [Zustand persistence suffix](#persistence) and the hook filename conventions below. |
| [`local-rules/no-tiny-hook-file`](./oxlint-rules/no-tiny-hook-file.js) | warn | A standalone `useName.ts` or `useName.tsx` hook has one to six lines of code. Blank lines, comments and the outer braces are ignored. `*Handlers` files are exempt. Inline a single-use hook. For a hook shared by unrelated callers, keep it and explain the exception with a scoped Oxlint comment. |
| [`local-rules/no-inline-on-click`](./oxlint-rules/no-inline-on-click.js) | warn | An inline `onXxx` handler in a component has more than four lines of code in its block. This includes events such as `onChange`. |

- `use…Handlers` returns at least one `handle…` function. It may also return `isLocalLoading` and `localError`. A handler that only forwards a call gets a warning.
- `useSet…` may return skeleton flags, `is…LoadingOnTop`, `refetch…` functions and named errors.
- `useAutoUpdate…` should call a setter, call an `update…Fn` helper or await work. Returning a handler triggers a warning.
- `useSubscribe…` is required for a hook declaring `const pusherClient = getPusherClient()`.

For example, `use-smth-hook` suggests `useEditSongModalHandlers` for async handlers
in `EditSongModal`. Group handlers that share inputs. Keep each modal instance's
state separate when extracting the hook.

## errors and responses

| Rule | Level | What it checks |
| --- | --- | --- |
| [`local-rules/no-vague-error-msg`](./oxlint-rules/no-vague-error-msg.js) | warn | An error message uses filler text or internal terms. Explain what failed and what the user can do next. |
| [`local-rules/no-restricted-syntax`](./oxlint-rules/no-restricted-syntax.js) | warn | Client code calls `.json()` with no arguments. Use [`readJsonBody(response, action)`](./libs/errorText.ts) so an HTML response produces a useful error. |

Both checks target TypeScript. The `.json()` check covers `components/`, `hooks/`,
`libs/`, `providers/`, `app/(site)/` and `app/features/`. It leaves API route handlers alone.

## environment

Use placeholders in [`.env.example`](./.env.example) and declare the corresponding
keys in [`env.d.ts`](./env.d.ts). Run `pnpm exec oxlint --no-ignore=vcs env.d.ts`
to check the declarations, example, [Dockerfile](./Dockerfile) and [Compose file](./docker-compose.yml).

| Rule | Level | What it checks |
| --- | --- | --- |
| [`local-rules/envs-order`](./oxlint-rules/envs/envs-order.js) | warn | Match the names and order in `ProcessEnv` to the example. Group related keys and leave two blank lines before the final group of settings with defaults. |
| [`local-rules/no-unused-defined-envs`](./oxlint-rules/envs/no-unused-defined-envs.js) | warn | A declared name occurs nowhere in project sources. Check external consumers before removing it. |
| [`local-rules/no-used-not-defined-envs`](./oxlint-rules/envs/no-used-not-defined-envs.js) | warn | A `process.env.NAME` read or Docker reference has no declaration. Node supplies `NODE_ENV`. Docker also accepts the host's optional `NEXT_PUBLIC_SITE_URL`. |
| [`local-rules/no-process-env-non-null-assertion`](./oxlint-rules/envs/no-process-env-non-null-assertion.js) | warn | `process.env.MUSIC_TOKEN!` assumes the variable exists. Read `process.env.MUSIC_TOKEN` and handle missing values where needed. |
| [`local-rules/docker-envs-sync`](./oxlint-rules/envs/docker-envs-sync.js) | warn | Check Dockerfile `ARG`, Compose `build.args` and Compose `environment` separately in example order. Build arguments take only `NEXT_PUBLIC_*` keys. Runtime takes all keys. |

Oxlint reports source reads on the expression. The [Docker and Compose reader](./oxlint-rules/envs/compose-env-processor.js)
collects names and line numbers when Oxlint checks `env.d.ts`. For example, putting
`MUSIC_TOKEN` in Compose `environment` alone passes. Adding it to `build.args`
also triggers a warning. Declaration fixes only edit `env.d.ts`.

## project structure

Oxlint runs the folder, image and dependency checks once through [`next.config.js`](./next.config.js).
Use `pnpm exec oxlint --no-ignore=vcs next.config.js` to run them directly. The importer check runs on TypeScript declarations.

| Rule | Level | What it checks |
| --- | --- | --- |
| [`local-rules/check-importers`](./oxlint-rules/feature-slice-design/check-importers.js) | warn | An exported implementation file under `app/` has no readers, or belongs to a different feature according to its imports. |
| [`local-rules/no-pointless-folder`](./oxlint-rules/no-pointless-folder.js) | warn | Both `test/` and `tests/` exist at the project root. |

## JavaScript and TypeScript

### Variables and imports

| Rule | Level | What it checks |
| --- | --- | --- |
| `no-unused-vars` | warn | A binding is unused. The rule checks caught errors and values used only as types. In `.ts` and `.tsx` files, a leading underscore exempts parameters. |
| `no-unused-expressions` | warn | An expression has no observable effect. |
| `no-array-constructor` | error | An `Array` constructor call could use an array literal. |
| `import/no-anonymous-default-export` | warn | A default export has no name. |
| `no-var` | error | TypeScript code declares a variable with `var`. |
| `prefer-const` | error | A TypeScript `let` binding is never reassigned. |
| `prefer-rest-params` | error | TypeScript code uses `arguments` where a rest parameter works. |
| `prefer-spread` | error | TypeScript code uses `.apply()` where spread syntax works. |

### Type declarations and assertions

| Rule | Level | What it checks |
| --- | --- | --- |
| `typescript/ban-ts-comment` | error | A TypeScript directive suppresses a check in a prohibited way. |
| `typescript/no-duplicate-enum-values` | error | Two enum members have the same literal value. |
| `typescript/no-empty-object-type` | error | An empty object type or interface is too broad. |
| `typescript/no-explicit-any` | error | A type explicitly uses `any`. |
| `typescript/no-extra-non-null-assertion` | error | A non-null assertion is redundant. |
| `typescript/no-misused-new` | error | A construct signature or constructor appears in the wrong declaration. |
| `typescript/no-namespace` | error | Code declares a TypeScript namespace where a module would work. |
| `typescript/no-non-null-asserted-optional-chain` | error | A non-null assertion discards the possibility of `undefined` from optional chaining. |
| `typescript/no-require-imports` | error | Code imports a module with `require()`. |
| `typescript/no-this-alias` | error | A variable captures `this` under another name. |
| `typescript/no-unnecessary-type-constraint` | error | A generic constraint such as `extends unknown` adds no restriction. |
| `typescript/no-unsafe-declaration-merging` | error | A merged class and interface can claim fields the class never initializes. |
| `typescript/no-unsafe-function-type` | error | The broad `Function` type hides the call signature. |
| `typescript/no-wrapper-object-types` | error | A boxed type such as `String` replaces the primitive `string`. |
| `typescript/prefer-as-const` | error | A literal type assertion can use `as const`. |
| `typescript/prefer-namespace-keyword` | error | An internal namespace uses the older `module` keyword. |
| `typescript/triple-slash-reference` | error | A triple-slash reference bypasses the project's import conventions. |

## React and JSX

The React, compiler, import and accessibility overrides cover `.js`, `.jsx`, `.mjs`,
`.ts`, `.tsx`, `.mts` and `.cts`. Two local JSX rules mark bindings as used so that
`no-unused-vars` can account for references made through JSX.

| Rule | Level | What it checks |
| --- | --- | --- |
| [`local-rules/display-name`](./oxlint-rules/react-jsx.js) | error | An anonymous component or React wrapper lacks a display name. |
| [`local-rules/jsx-uses-react`](./oxlint-rules/react-jsx.js) | error | Marks the JSX factory and fragment bindings as used. |
| [`local-rules/jsx-uses-vars`](./oxlint-rules/react-jsx.js) | error | Marks variables referenced by JSX tags as used. |
| [`local-rules/no-deprecated`](./oxlint-rules/no-deprecated.js) | error | Code uses a deprecated React API. |
| `react/jsx-key` | error | An element in a list lacks a key. |
| `react/jsx-no-comment-textnodes` | error | Comment text would render as JSX content. |
| `react/jsx-no-duplicate-props` | error | An element repeats a prop. |
| `react/jsx-no-undef` | error | A JSX tag refers to a missing binding. |
| `react/no-children-prop` | error | An element passes `children` as an explicit prop. |
| `react/no-danger-with-children` | error | An element supplies both children and `dangerouslySetInnerHTML`. |
| `react/no-direct-mutation-state` | error | Code assigns directly to a class component's state. |
| `react/no-find-dom-node` | error | Code uses `findDOMNode`. |
| `react/no-is-mounted` | error | Code calls `isMounted()`. |
| `react/no-render-return-value` | error | Code relies on the value returned by `ReactDOM.render`. |
| `react/no-string-refs` | error | A component uses a string ref. |
| `react/no-unescaped-entities` | error | JSX text contains an unescaped special character. |
| `react/require-render-return` | error | A class component's `render` method is missing a return. |
| `react/rules-of-hooks` | error | A hook runs in the wrong place or in an inconsistent order. |
| [`local-rules/inline-hook-dependencies`](./oxlint-rules/inline-hook-dependencies.js) | warn | A custom hook named in a file comment captures a render value missing from its dependency array. |
| `react/exhaustive-deps` | warn | A hook's dependency list disagrees with the values the hook uses. |

## React Compiler

[`oxlint-rules/react-compiler.js`](./oxlint-rules/react-compiler.js) runs the compiler
in lint mode. The rules share one analysis for each parsed file, so an editor change
gets fresh results without a separate compiler run for every rule.

| Rule | Level | What it checks |
| --- | --- | --- |
| `react-compiler/static-components` | error | Code recreates a component during render. |
| `react-compiler/use-memo` | error | A `useMemo` callback fails to return a value. |
| `react-compiler/preserve-manual-memoization` | error | The compiler cannot preserve an existing memoization guarantee. |
| `react-compiler/incompatible-library` | warn | A library API conflicts with compiler memoization. |
| `react-compiler/immutability` | error | Code mutates props, state or another immutable value. |
| `react-compiler/globals` | error | Rendering changes a global value. |
| `react-compiler/refs` | error | Rendering reads or writes a ref in an unsafe way. |
| `react-compiler/set-state-in-effect` | error | An effect synchronously sets state and forces another render. |
| `react-compiler/error-boundaries` | error | A `try` block around JSX attempts to catch a child render error. |
| `react-compiler/purity` | error | Rendering calls an impure function. |
| `react-compiler/set-state-in-render` | error | A state update during render can cause a render loop. |
| `react-compiler/unsupported-syntax` | warn | The compiler cannot process a language construct. |
| `react-compiler/config` | error | The compiler configuration is invalid. |
| `react-compiler/gating` | error | A setting that controls where compiled code runs is invalid. |

## accessibility

| Rule | Level | What it checks |
| --- | --- | --- |
| `jsx-a11y/alt-text` | warn | An `img` or `Image` element lacks appropriate alternative text. |
| `jsx-a11y/aria-props` | warn | An ARIA attribute name is invalid. |
| `jsx-a11y/aria-proptypes` | warn | An ARIA attribute has the wrong kind of value. |
| `jsx-a11y/aria-unsupported-elements` | warn | An element cannot take the supplied ARIA attributes or role. |
| `jsx-a11y/role-has-required-aria-props` | warn | A role is missing a required ARIA attribute. |
| `jsx-a11y/role-supports-aria-props` | warn | A role does not support one of the supplied ARIA attributes. |

## Next.js

| Rule | Level | What it checks |
| --- | --- | --- |
| [`local-rules/no-img-element`](./oxlint-rules/no-img-element.js) | warn | A plain `<img>` has attributes. The rule skips direct children of `<picture>` and certain metadata files. |
| `nextjs/google-font-display` | warn | A Google Fonts URL lacks a suitable `display` setting. |
| `nextjs/google-font-preconnect` | warn | A Google Fonts connection lacks the required preconnect hint. |
| `nextjs/next-script-for-ga` | warn | Google Analytics uses a plain script tag. |
| `nextjs/no-async-client-component` | warn | A client component is declared `async`. |
| `nextjs/no-before-interactive-script-outside-document` | warn | A `beforeInteractive` script appears outside an allowed document or layout. |
| `nextjs/no-css-tags` | warn | A stylesheet is included through a manual link tag. |
| `nextjs/no-head-element` | warn | A page uses a raw `<head>` where Next.js manages the head. |
| `nextjs/no-html-link-for-pages` | error | A plain anchor navigates to an internal page that should use `Link`. |
| `nextjs/no-page-custom-font` | warn | A custom font loads for only one page. |
| `nextjs/no-styled-jsx-in-document` | warn | A custom document contains `styled-jsx`. |
| `nextjs/no-sync-scripts` | error | A synchronous script can block rendering. |
| `nextjs/no-title-in-document-head` | warn | The custom document's `Head` contains a page title. |
| `nextjs/no-typos` | warn | A Next.js data-fetching export appears to be misspelled. |
| `nextjs/no-unwanted-polyfillio` | warn | A script requests polyfills that Next.js already provides. |
| `nextjs/inline-script-id` | error | An inline `next/script` component lacks an ID. |
| `nextjs/no-assign-module-variable` | error | A declaration assigns to the reserved `module` name. |
| `nextjs/no-document-import-in-page` | error | Code imports `next/document` outside the custom document. |
| `nextjs/no-duplicate-head` | error | A custom document renders more than one `Head`. |
| `nextjs/no-head-import-in-document` | error | A custom document imports `next/head`. |
| `nextjs/no-script-component-in-head` | error | A `next/script` component appears inside `next/head`. |

## Change a rule

### Decide what needs to change

First reproduce the warning on one file. Read the message, inspect the highlighted
expression and find a nearby example that should pass. For a real issue, make the
smallest change that preserves behavior. If valid code triggers a warning, narrow
the rule and keep the original failing case as a check against weakening it.

For example, `no-call-result-call` should catch `getHandler()(id)` and allow
`client.fetch().json()`. A fix that skips every nested call would miss the first case.

When an exception is intentional, limit it to the relevant rule and line. Explain
the reason so the next person knows when the exception can go away.

```ts
// oxlint-disable-next-line local-rules/no-unused-defined-envs -- The hosting service reads this key.
HOSTING_SERVICE_ID: string
```

`reportUnusedDisableDirectives` is set to `warn`. Remove a directive once the code
passes without it. If the same exception keeps appearing, check whether the rule
can recognize that case directly.

### Add a local rule

Follow [`no-call-result-call.js`](./oxlint-rules/obvious/no-call-result-call.js) from its
export through [the registry](./oxlint-rules/index.js) to [the config](./.oxlintrc.json).

1. Create a CommonJS module in the relevant `oxlint-rules/` folder. Export an object keyed
   by the rule ID. Put the messages in `meta.messages` and return the visitors from
   `create(context)`. Report the smallest expression that shows the problem so the
   editor underlines the right code.
2. Spread the module into `rules` in `oxlint-rules/index.js`. For example,
   `...require("./obvious/prefer-early-return")` registers `prefer-early-return`.
   The plugin name supplies the `local-rules/` prefix.
3. Enable the full ID in `rules` or an override for the intended files.
   For example, `"local-rules/prefer-early-return": "warn"` belongs in the
   override that covers `.js`, `.mjs`, `.cjs`, `.ts` and `.tsx`.
4. Use `RuleTester` from `oxlint/plugins-dev`. Follow [the call examples](./tests/noCallResultCall.test.mjs)
   for valid code, invalid code, JSX and TypeScript wrappers. For an automatic fix,
   check the resulting code and make sure a second pass leaves it alone.
5. Run `node --test tests/localOxlintRules.test.mjs` to check registration and configuration.
   Run the test for the rule, lint an affected source file and compare the
   [project counts](#count-warnings). Update the table in this guide.

```sh
node --test tests/noCallResultCall.test.mjs
pnpm exec oxlint --no-ignore=vcs components/EditSongModal.tsx
pnpm lint
```

### Reuse the setup in another project

Start with the Oxlint version in [`package.json`](./package.json). Copy the configuration,
the plugins you intend to use and the helpers they import. The compiler plugin also
needs `@babel/core` and `babel-plugin-react-compiler`. Adjust framework plugins,
file patterns, client folders and the filenames used by repository-wide checks.
Run `--print-config` and lint a representative file before choosing the warning limit.

## Troubleshooting

| Symptom | First check |
| --- | --- |
| The command prints only warnings and exits with a failure | `pnpm lint` sets `--max-warnings 0`. Use the [warning report](#count-warnings) to see which rules fired. |
| A rule never runs | Check the plugin export, its full ID, the matching `overrides[].files` pattern and `ignorePatterns`. Check the file with `--debug files`. |
| A plugin cannot load | Read the first missing module or path in the error. Check relative imports and the installed dependency versions. |
| A folder, image or dependency warning appears on `next.config.js` | Those checks run there once per project. The message identifies the folder, image or package to inspect. |
| Editing a file feels slow | Time the same file before and after the change with `time pnpm exec oxlint --no-ignore=vcs components/EditSongModal.tsx`. Compare with a full run. |

Keep repository scans tied to one file. Check a file's name and extension before
walking its syntax tree. When several rules need the same analysis, share it per
parsed file so later edits to the same path get fresh results.

## Review notes

These are manual review ideas. The names below have no entries in the current
Oxlint configuration.

### Ownership and reuse

- Find the real callers before moving a helper. Follow re-exports, aliases and
  dynamic imports. Keep a single caller's helper private when possible. For two
  features, place their common code with the closest owner that both can import.
- A `shared` helper should work in another project without dragging along a route,
  store or feature. Check its imports and behavior before moving it.
- When two screens render the same block, extract the common UI and keep
  screen-specific actions with each caller. Share state only when changes in one
  instance should affect the other. Check both screens after the move.
- For a deep import into another feature, expose the type or function through
  its owner's public exports. Check for circular imports and update every caller
  before removing the old path.

| Topic | Review ideas |
| --- | --- |
| Imports and boundaries | `no-high-level-import`, `encapsulate-widget`, `require-widget-isolation`, `no-solo-importer`, `no-pointless-component` |
| Store and hook dependencies | `no-zustand-types-in-store-file`, `no-fn-in-deps` |
| Naming and repeated values | `no-vague-ctx-idx-names`, `no-throwaway-alias`, `prefer-shared-string-const`, `sdk-method-naming` |
| Queries and errors | `no-duplicated-get-select`, `no-split-supabase-query`, `no-req-json-catch` |
| Branches and formatting | `one-liner-arrow-fn`, `prefer-ternary`, `no-duplicate-branch` |
| JSX attributes | `attributes-order`, `style-before-classname` |
| Styling | `no-classname-partial-interpolation`, `no-danger-text-on-foreground-accent`, `no-unknown-width-or-height` |
| Wording and comments | `no-banned-words`, `require-todo-feat-tag` |
| Plan names and order | `require-plan-file-naming`, `require-plan-title-w-structure`, `require-plan-order`, `require-plan-ctrl-f` |
| Plan content | `require-plan-legend-w-structure`, `require-long-plan-intro`, `require-merged-plan-todo-intro`, `require-plan-todo-w-structure` |
| Plan tracking | `require-plan-tracker-w-structure`, `no-plan-past-testing-ends-at` |
