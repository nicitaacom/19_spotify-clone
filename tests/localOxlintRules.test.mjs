import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { RuleTester } from "oxlint/plugins-dev"
import plugin from "../oxlint-rules/index.js"

const root = join(import.meta.dirname, "..")

test("each local rule is registered once and every plugin rule is enabled", () => {
  const load = createRequire(import.meta.url)
  const config = load("../.oxlintrc.json")
  const directory = join(root, "oxlint-rules")
  const modules = globSync("**/*.js", { cwd: directory, exclude: ["utils/**", "**/.env.local", "**/.env.local.*"] })
  const registered = new Set()

  for (const file of modules) {
    for (const [id, rule] of Object.entries(load(join(directory, file)))) {
      if (typeof rule.create !== "function") continue
      assert.equal(plugin.rules[id], rule, file)
      assert.ok(!registered.has(id), id)
      registered.add(id)
    }
  }

  assert.deepEqual(registered, new Set(Object.keys(plugin.rules)))

  const enabled = new Set()

  for (const { rules } of [config, ...config.overrides]) {
    for (const [id, value] of Object.entries(rules)) {
      const level = Array.isArray(value) ? value[0] : value
      if (["warn", "error", 1, 2].includes(level)) enabled.add(id)
    }
  }

  const plugins = config.jsPlugins.map(file => load(join(root, file)))
  assert.ok(plugins.includes(plugin))

  for (const { meta, rules } of plugins) {
    for (const id of Object.keys(rules)) assert.ok(enabled.has(meta.name + "/" + id), id)
  }
})

function lint(rule, code, errors, { cwd, ...options } = {}) {
  const tester = new RuleTester({ cwd })
  const sample = { code, filename: "components/EditSongModal.jsx", ...options }

  tester.run(rule, plugin.rules[rule], {
    valid: errors.length ? [] : [sample],
    invalid: errors.length ? [{ ...sample, errors }] : [],
  })
}

test("a value parsed solely for a local hook should be computed in that hook", () => {
  const code = [
    'import { useCurrentPlaylist } from "@/hooks/useCurrentPlaylist"',
    'import { useRemotePlaylist } from "playlist-sdk"',
    "function EditSongModal({ pathname, userId }) {",
    "  const routeSlug = pathname?.match(/^\\/playlists\\/([^/]+)\\/?$/)?.[1]",
    "  const remoteSlug = pathname.toLowerCase()",
    "  const sharedSlug = pathname.trim()",
    "  const playlist = useCurrentPlaylist(userId, routeSlug, sharedSlug)",
    "  useRemotePlaylist(remoteSlug)",
    "  return <div>{sharedSlug}{playlist.title}</div>",
    "}",
  ].join("\n")
  lint("no-pointless-prop", code, [{ line: 4, message: /Compute "routeSlug" inside useCurrentPlaylist/ }])
})

test("folder warning is reported once from the project config when test and tests coexist", t => {
  const cwd = mkdtempSync(join(tmpdir(), "oxlint-test-folders-"))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const lintConfig = errors => lint("no-pointless-folder", "module.exports = {}", errors, { cwd, filename: "next.config.js" })

  mkdirSync(join(cwd, "tests"))
  lintConfig([])
  mkdirSync(join(cwd, "test"))
  lintConfig([{ messageId: "duplicateTests" }])
})

test("declaration and function counts are independent of line breaks", () => {
  const lines = [
    "function EditSongModal() {",
    "const first = 1, second = 2;",
    "function third() { return first + second }",
    "return <div>{third()}</div>",
    "}",
  ]

  for (const separator of ["\n", " "]) {
    lint("no-endless-consts-fns-blob", lines.join(separator), [
      {
        messageId: "tooManyDeclarations",
        data: { component: "EditSongModal", count: 3, limit: 2 }
      },
    ], { options: [{ maxDeclarations: 2 }] })
  }

  lint("no-endless-consts-fns-blob", lines.join("\n"), [])
})

test("effects that fetch and set state or log validation prompt a useSet hook", () => {
  const code = `
    function EditSongModal() {
      useEffect(() => {
        async function load() { setSong(await selectDBSong()) }
        load()
      }, [])
      React.useEffect(() => { console.log("no user") }, [])
      useEffect(() => {
        document.addEventListener("visibilitychange", sync)
        return () => document.removeEventListener("visibilitychange", sync)
      }, [])
      return <div />
    }
  `

  lint("use-smth-hook", code, [
    { messageId: "preferSetHookFetch" }, { messageId: "preferSetHookValidation" },
  ])
})

test("a hook that sets state in an effect and returns isSkeleton uses the useSet prefix", () => {
  const code = `
    const useSongs = () => {
      useEffect(() => { setSongs([]) }, [])
      return { isSkeleton: false }
    }
    function useSetAlbums() {
      useEffect(() => { setAlbums([]) }, [])
      return { isSkeleton: false }
    }
  `

  lint("use-smth-hook", code, [
    {
      messageId: "setHookWrongName",
      data: { hook: "useSongs", suggestion: "useSetSongs" }
    },
  ], { filename: "hooks/useSongs.mjs" })
})

test("async handlers suggest the component's handlers hook across declaration styles", () => {
  const code = `
    const EditSongModal = memo(() => {
      const addToCurrentPlaylist = async () => {}
      async function removeFromPlaylist() {}
      const save = useCallback(async () => {}, [])
      const close = () => {}
      return <div />
    })
    function useEditSongModalHandlers() {
      const save = async () => {}
      return { save }
    }
  `

  lint("use-smth-hook", code, ["addToCurrentPlaylist", "removeFromPlaylist", "save"].map(
    handler => `Create useEditSongModalHandlers and move ${handler} into it.`,
  ))
})

test("Zustand store definitions belong in useName.ts files, including private factories", () => {
  const rule = "zustand-file-starts-with-use"
  const factory = [
    'import { createStore } from "zustand/vanilla"',
    'function createMySongsStore() {',
    '  return createStore<State>()(set => ({ songs: [] }))',
    '}',
  ].join("\n")
  const error = { messageId: "storeFilename", line: 3, column: 9, endColumn: 20 }
  lint(rule, factory, [error], { filename: "components/MySongsContent.tsx" })
  lint(rule, factory, [error], { filename: "store/useMySongs.tsx" })
  lint(rule, factory, [], { filename: "store/useMySongs.ts" })

  const stores = 'import { create as make } from "zustand"; const first = make(init); const second = make(other)'
  lint(rule, stores, [{ messageId: "storeFilename" }], { filename: "store/user.ts" })
  lint(rule, 'import { useStore } from "zustand"; const songs = useStore(store)', [], { filename: "Songs.tsx" })
  lint(rule, 'import { create } from "zustand"; function render(create) { return create(data) }', [], { filename: "Songs.tsx" })
})

function lintProject(t) {
  const cwd = mkdtempSync(join(tmpdir(), "oxlint-config-"))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  writeFileSync(join(cwd, "package.json"), "{}")
  return cwd
}

function projectDiagnostics(cwd, ...files) {
  const output = execFileSync(process.execPath, [
    join(root, "node_modules/oxlint/bin/oxlint"), "-c", join(root, ".oxlintrc.json"), "-f", "json", ...files,
  ], { cwd, encoding: "utf8" })
  return JSON.parse(output).diagnostics
}

test("the project config loads the local plugin and warns on derived hook arguments", t => {
  const cwd = lintProject(t)

  writeFileSync(join(cwd, "Example.tsx"),
    'import { usePlaylist } from "@/hooks/usePlaylist"; export function Example({ path }) { const slug = path.trim(); usePlaylist(slug); return <div /> }',
  )

  const findings = projectDiagnostics(cwd, "Example.tsx")
  assert.ok(findings.some(d => d.code === "local-rules(no-pointless-prop)" && d.severity === "warning"))
})

test("the project config reports each environment rule once and accepts runtime-only keys", t => {
  const cwd = lintProject(t)
  const declarations = "interface ProcessEnv {\n  NEXT_PUBLIC_MUSIC_URL: string\n  MUSIC_TOKEN: string\n}\n"
  const source = "console.log(process.env.NEXT_PUBLIC_MUSIC_URL, process.env.MUSIC_TOKEN, process.env.NODE_ENV)"
  const runtimeUrl = "      - NEXT_PUBLIC_MUSIC_URL=${NEXT_PUBLIC_MUSIC_URL}"

  const compose = [
    "services:",
    "  web:",
    "    build:",
    "      args:",
    "        - NEXT_PUBLIC_MUSIC_URL=${NEXT_PUBLIC_MUSIC_URL}",
    "    environment:",
    runtimeUrl,
    "      - MUSIC_TOKEN=${MUSIC_TOKEN:-}",
  ]

  writeFileSync(join(cwd, ".env.example"), "NEXT_PUBLIC_MUSIC_URL=\nMUSIC_TOKEN=\n")
  writeFileSync(join(cwd, "env.d.ts"), declarations)
  writeFileSync(join(cwd, "music.ts"), source)
  writeFileSync(join(cwd, "Dockerfile"), "ARG NEXT_PUBLIC_MUSIC_URL\nENV NEXT_PUBLIC_MUSIC_URL=$NEXT_PUBLIC_MUSIC_URL")
  writeFileSync(join(cwd, "docker-compose.yml"), compose.join("\n"))
  assert.deepEqual(projectDiagnostics(cwd, "env.d.ts", "music.ts"), [])

  writeFileSync(join(cwd, "env.d.ts"), declarations.replace("}", "  UNUSED_KEY: string\n}"))
  writeFileSync(join(cwd, "checkKeys.ts"), "export const keys = ['UNUSED_KEY']")
  writeFileSync(join(cwd, "example.test.mjs"), "console.log('UNUSED_KEY')")
  writeFileSync(join(cwd, "music.ts"), source.replace("MUSIC_TOKEN", "MUSIC_TOKEN!") + "\nconsole.log(process.env.UNKNOWN_KEY)")
  writeFileSync(join(cwd, "docker-compose.yml"), compose.filter(line => line !== runtimeUrl).join("\n"))

  const findings = projectDiagnostics(cwd, "env.d.ts", "music.ts")
  assert.ok(findings.every(d => d.severity === "warning"))

  assert.deepEqual(findings.map(d => d.code).sort(), [
    "local-rules(docker-envs-sync)",
    "local-rules(envs-order)",
    "local-rules(no-process-env-non-null-assertion)",
    "local-rules(no-unused-defined-envs)",
    "local-rules(no-used-not-defined-envs)",
  ])

  assert.match(findings.find(d => d.code === "local-rules(docker-envs-sync)").message, /environment.*NEXT_PUBLIC_MUSIC_URL/)
})

test("Docker references include their file and line even with Compose defaults", t => {
  const cwd = lintProject(t)
  const file = { cwd, filename: join(cwd, "env.d.ts") }
  const declarations = "interface ProcessEnv {\n  TOKEN: string\n}"
  writeFileSync(join(cwd, "Dockerfile"), "# ARG COMMENT\nARG MISSING\nENV PORT=3000\nENV NAME=$TYPO")
  writeFileSync(join(cwd, "docker-compose.yml"), "environment:\n  # - IGNORED=${IGNORED}\n  - TOKEN=${BAD_TOKEN:-}\n  - EXTRA=${EXTRA}")

  lint("no-used-not-defined-envs", declarations, [
    { message: /Dockerfile line 2 uses "MISSING"/ },
    { message: /Dockerfile line 4 uses "TYPO"/ },
    { message: /docker-compose.yml line 3 uses "BAD_TOKEN"/ },
    { message: /docker-compose.yml line 4 uses "EXTRA"/ },
  ], file)
})

test("Docker build arguments exclude server keys and runtime order follows the example", t => {
  const cwd = lintProject(t)
  const file = { cwd, filename: join(cwd, "env.d.ts") }
  const declarations = "interface ProcessEnv {\n  NEXT_PUBLIC_MUSIC_URL: string\n  TOKEN: string\n}"
  writeFileSync(join(cwd, ".env.example"), "NEXT_PUBLIC_MUSIC_URL=\nTOKEN=\n")
  writeFileSync(join(cwd, "Dockerfile"), "ARG TOKEN")
  writeFileSync(join(cwd, "docker-compose.yml"), "build:\n  args:\n    NEXT_PUBLIC_MUSIC_URL:\n    TOKEN:\nenvironment:\n  TOKEN:\n  NEXT_PUBLIC_MUSIC_URL:")

  lint("docker-envs-sync", declarations, [
    {
      line: 2,
      message: /Dockerfile ARG is missing "NEXT_PUBLIC_MUSIC_URL"/,
    },
    {
      line: 2,
      message: /environment should list "NEXT_PUBLIC_MUSIC_URL" before "TOKEN"/,
    },
    {
      line: 3,
      message: /Dockerfile line 1 passes "TOKEN"/,
    },
    {
      line: 3,
      message: /docker-compose.yml line 4 passes "TOKEN"/,
    },
  ], file)
})

test("example spacing and group checks leave the example untouched", t => {
  const cwd = lintProject(t)
  const file = { cwd, filename: join(cwd, "env.d.ts") }
  const declarations = "interface ProcessEnv {\n  TOKEN: string\n  LIMIT: string\n  STRIPE_KEY: string\n}"
  const example = "TOKEN=\nLIMIT=10\nSTRIPE_KEY=\n"
  writeFileSync(join(cwd, ".env.example"), example)

  lint("envs-order", declarations, [
    { message: /two blank lines.*LIMIT/ },
    { message: /move "STRIPE_KEY".*above "LIMIT"/ },
  ], file)

  assert.equal(readFileSync(join(cwd, ".env.example"), "utf8"), example)
})

test("declaration fixes add and reorder keys without editing .env.example", t => {
  const cwd = lintProject(t)
  const example = "FIRST=\nSECOND=\n"
  const filename = join(cwd, "env.d.ts")
  const output = "interface ProcessEnv {\n  FIRST: string\n  SECOND: string\n}"
  writeFileSync(join(cwd, ".env.example"), example)
  const tester = new RuleTester({ cwd })

  tester.run("envs-order", plugin.rules["envs-order"], {
    valid: [{ filename, code: output }],
    invalid: [
      {
        filename,
        code: "interface ProcessEnv {\n  FIRST: string\n}",
        errors: [{ messageId: "missingDeclaration" }],
        output,
      },
      {
        filename,
        code: "interface ProcessEnv {\n  SECOND: string\n  FIRST: string\n}",
        errors: [{ messageId: "wrongOrder" }],
        output,
      },
    ],
  })

  assert.equal(readFileSync(join(cwd, ".env.example"), "utf8"), example)
})

test("non-null assertions only warn on environment lookups", () => {
  const file = { filename: "music.ts" }
  const rule = "no-process-env-non-null-assertion"
  lint(rule, "const url = process.env.MUSIC_URL ?? other.env.MUSIC_URL!", [], file)
  lint(rule, "const url = process.env['MUSIC_URL']!", [{ messageId: "noNonNullAssertion" }], file)
})

test("the Store suffix follows persistence on the actual Zustand initializer", () => {
  const rule = "hook-naming-convention"
  const persisted = [
    'import { create as make } from "zustand"',
    'import { devtools, persist as save } from "zustand/middleware"',
    'const init = save(volume, { name: "volume" })',
    'export const useVolume = make<State>()(devtools(init))',
  ].join("\n")
  const plain = 'import { createStore } from "zustand/vanilla"; const volume = createStore(init) // persist(init)'

  lint(rule, persisted, [{ messageId: "nonStoreHasPersist", line: 4 }], { filename: "store/useVolume.ts" })
  lint(rule, persisted.replace("useVolume =", "useVolumeStore ="), [], { filename: "store/useVolumeStore.ts" })
  lint(rule, plain, [{ messageId: "storeMissingPersist" }], { filename: "store/useVolumeStore.tsx" })
  lint(rule, plain, [], { filename: "store/useVolume.ts" })
  lint(rule, 'import { useStore } from "zustand"; useStore(volume)', [], { filename: "useVolumeStore.ts" })
  lint(rule, 'import { create } from "zustand"; const persist = x => x; create(persist(init))', [], { filename: "useVolume.ts" })
})

test("hook naming checks returned handlers, setter results, automatic updates and subscriptions", () => {
  const rule = "hook-naming-convention"
  const handlers = { filename: "useSongHandlers.ts" }
  const update = { filename: "useAutoUpdateSongs.ts" }
  const client = 'const pusherClient = getPusherClient()'

  lint(rule, 'const useSongHandlers = () => ({ handlePlay: () => { if (ready) play() }, localError: null })', [], handlers)

  lint(rule, 'function useSongHandlers() { const handlePlay = useCallback(() => play(), []); return { handlePlay } }',
    [{ messageId: "trivialPassthroughHandler" }], handlers)

  lint(rule, 'export const useSongHandlers = () => ({ count: 1, play: () => {} })', [
    { messageId: "handlersReturnsNonFunction" },
    { messageId: "handlersReturnsNonHandleName" },
    { messageId: "handlersFileHasNoHandlers" },
  ], handlers)

  lint(rule, 'export const useSetSongs = () => ({ isSkeleton: true, songs: [] })',
    [{ messageId: "setFileWrongReturn" }], { filename: "useSetSongs.ts" })

  lint(rule, 'export function useAutoUpdateSongs() { useEffect(() => setSongs([]), []) }', [], update)

  lint(rule, 'export function useAutoUpdateSongs() { return { handlePlay: () => {} } }',
    [{ messageId: "autoUpdateReturnsHandlers" }, { messageId: "autoUpdateNoOp" }], update)

  lint(rule, client, [{ messageId: "pusherHookWrongName" }], { filename: "useSongs.ts" })
  lint(rule, client, [], { filename: "useSubscribeSongs.ts" })
})

test("custom hooks cannot create Zustand stores, even in correctly named files", () => {
  const rule = "no-zustand-in-custom-hook"
  const file = { filename: "useHotKey.ts" }
  const error = { messageId: "storeInHook", data: { hook: "useHotKey" } }
  const imports = 'import { create, useStore } from "zustand"; '

  lint(rule, imports + 'export function useHotKey() { return create(init) }', [error], file)

  lint(rule, 'import { createStore as make } from "zustand/vanilla"; export const useSongHandlers = () => useMemo(() => make<State>()(init), [])',
    [{ messageId: "storeInHook", data: { hook: "useSongHandlers" } }], { filename: "useSongHandlers.tsx" })

  lint(rule, 'import * as zustand from "zustand"; export default () => zustand.create(init)', [error], file)
  lint(rule, imports + 'export const useHotKey = create(init); function useKeys() { return useHotKey().keys }', [], file)
  lint(rule, imports + 'const store = create(init); function useHotKey() { return useStore(store, s => s.keys) }', [], file)
  lint(rule, imports + 'function useHotKey(create) { return create(init) }', [], file)
})

test("store factories used by custom hooks are resolved by binding and reported once", () => {
  const rule = "no-zustand-in-custom-hook"
  const file = { filename: "useMySongs.ts" }
  const factory = 'import { createStore } from "zustand/vanilla"\nfunction make() { return createStore<State>()(init) }\n'
  const error = { messageId: "storeInHook", data: { hook: "useMySongs" }, line: 2, column: 25, endColumn: 36 }

  lint(rule, factory + 'function useMySongs() { return useState(() => make()) }', [error], file)
  lint(rule, factory + 'const useMySongs = () => React.useState(make)', [error], file)
  lint(rule, factory + 'const useMySongs = () => [make(), make()]', [error], file)
  lint(rule, factory + 'function useMySongs(make) { return make() }', [], file)
  lint(rule, factory + 'function Songs() { return useState(make) }', [], file)
})

test("a hook that only returns the whole store warns on its name even with an imported factory", () => {
  const rule = "no-zustand-in-custom-hook"
  const file = { filename: "useMySongs.ts" }
  const hook = [
    'export default function useMySongs(initialSongs) {',
    '  const [store] = useState(() => createMySongsStore(initialSongs))',
    '  return useStore(store)',
    '}',
  ].join("\n")
  const imports = 'import { createStore, useStore } from "zustand"\n'
  const error = { messageId: "storeWrapper", data: { hook: "useMySongs" }, line: 3, column: 24, endColumn: 34 }

  lint(rule, imports + 'function createMySongsStore(songs) { return createStore(() => ({ songs })) }\n' + hook, [error], file)
  lint(rule, imports + 'import { createMySongsStore } from "./songs"\n' + hook, [error], file)
  lint(rule, imports + 'function useMySongs(useStore) { return useStore(store) }', [], file)
  lint(rule, imports + 'function useMySongs() { if (!store) throw Error(); return useStore(store) }', [], file)
  lint(rule, imports + 'function useMySongs() { const state = useStore(store); return state.songs }', [], file)
})

test("a store wrapper can forward a bound hook or a whole store through a local variable", () => {
  const rule = "no-zustand-in-custom-hook"
  const file = { filename: "useSongs.ts" }
  const errors = [{ messageId: "storeWrapper", data: { hook: "useSongs" } }]
  const imported = 'import { usePlayer as read } from "@/store/usePlayer"; '

  lint(rule, imported + 'export const useSongs = () => read()', errors, file)
  lint(rule, imported + 'export function useSongs(read) { return read() }', [], file)
  lint(rule, 'import { useStore as read } from "zustand"; const useSongs = () => { const state = read(store); return state }', errors, file)
  lint(rule, 'import { create } from "zustand"; const usePlayer = create(init); const useSongs = () => usePlayer()', errors, file)
  lint(rule, 'import { useStore } from "another-library"; const useSongs = () => useStore(store)', [], file)
})

test("an imported vanilla store is recognized by its definition even under a local alias", t => {
  const cwd = mkdtempSync(join(tmpdir(), "oxlint-vanilla-store-"))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const file = { cwd, filename: join(cwd, "useMySongs.ts") }
  const rule = "no-zustand-in-custom-hook"

  writeFileSync(join(cwd, "songs.ts"), 'import { createStore } from "zustand/vanilla"; export const songs = createStore(init); export const other = {}')

  lint(rule, 'import { songs as state } from "./songs"; export const useMySongs = () => state', [{ messageId: "storeWrapper" }], file)
  lint(rule, 'import { other as state } from "./songs"; export const useMySongs = () => state', [], file)
})

test("tiny hook files count code in default exports and one-line arrows, excluding blank lines and comments", () => {
  const rule = "no-tiny-hook-file"
  const file = { filename: "useMySongs.ts" }
  const code = [
    'export default function useMySongs(initialSongs) {',
    '  // useEffect() is mentioned only in a comment',
    '  const [store] = useState(() => createMySongsStore(initialSongs))',
    '',
    '  /* blank and comment-only lines are ignored */',
    '  return useStore(store) // keep this line',
    '}',
  ].join("\n")

  lint(rule, code, [{ line: 1, column: 24, endColumn: 34, message: /2 lines of code.*share it\.$/ }], file)
  lint(rule, 'const useMySongs = () => readSongs()', [{ message: /1 line of code/ }], file)
  lint(rule, 'export default () => { useEffect(refresh, []) }', [{ message: /event handler/ }], file)
  lint(rule, code, [], { filename: "useSongHandlers.tsx" })
  lint(rule, code, [], { filename: "MySongsContent.tsx" })
  lint(rule, 'function useMySongs() { /* empty */ }', [], file)
  lint(rule, 'export const useMySongs = create(init)', [], file)
})

test("the tiny hook cutoff is seven lines in the hook matching the filename", () => {
  const rule = "no-tiny-hook-file"
  const file = { filename: "useSongs.tsx" }
  const hook = count => 'const useOther = () => read()\nexport function useSongs() {\n' + '  step()\n'.repeat(count) + '}'

  lint(rule, hook(6), [{ line: 2, message: /6 lines of code/ }], file)
  lint(rule, hook(7), [], file)
})
