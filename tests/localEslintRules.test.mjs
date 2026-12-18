import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { ESLint, Linter } from "eslint"
import rules from "../eslint-rules/index.js"

function lint(rule, code, { filename = "components/EditSongModal.jsx", cwd, options = [] } = {}) {
  const linter = new Linter({ cwd })
  const ruleId = `local-rules/${rule}`
  const messages = linter.verify(code, [{
    files: ["**/*.{jsx,mjs}"],
    languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
    plugins: { "local-rules": { rules } },
    rules: { [ruleId]: ["warn", ...options] },
  }], { filename })
  for (const message of messages) {
    assert.equal(message.ruleId, ruleId, message.message)
    assert.equal(message.severity, 1)
  }
  return messages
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
  const messages = lint("no-pointless-prop", code)
  assert.equal(messages.length, 1)
  assert.equal(messages[0].line, 4)
  assert.match(messages[0].message, /Compute "routeSlug" inside useCurrentPlaylist/)
})

test("folder warning is reported once from the project config when test and tests coexist", t => {
  const cwd = mkdtempSync(join(tmpdir(), "eslint-test-folders-"))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const lintConfig = () => lint("no-pointless-folder", "export default []", { cwd, filename: "eslint.config.mjs" })

  mkdirSync(join(cwd, "tests"))
  assert.deepEqual(lintConfig(), [])
  mkdirSync(join(cwd, "test"))
  assert.deepEqual(lintConfig().map(message => message.messageId), ["duplicateTests"])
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
    const messages = lint("no-endless-consts-fns-blob", lines.join(separator), { options: [{ maxDeclarations: 2 }] })
    assert.deepEqual(messages.map(message => message.messageId), ["tooManyDeclarations"])
    assert.match(messages[0].message, /has 3 local declarations/)
  }
  assert.deepEqual(lint("no-endless-consts-fns-blob", lines.join("\n")), [])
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
  assert.deepEqual(lint("use-smth-hook", code).map(message => message.messageId), [
    "preferSetHookFetch", "preferSetHookValidation",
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
  const messages = lint("use-smth-hook", code, { filename: "hooks/useSongs.mjs" })
  assert.deepEqual(messages.map(message => message.messageId), ["setHookWrongName"])
  assert.match(messages[0].message, /Name it useSetSongs/)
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
  const messages = lint("use-smth-hook", code)
  for (const [index, handler] of ["addToCurrentPlaylist", "removeFromPlaylist", "save"].entries()) {
    assert.equal(messages[index]?.message, `Create useEditSongModalHandlers and move ${handler} into it.`)
  }
  assert.equal(messages.length, 3)
})

test("the project config reloads the rule list in an ESLint process with stale imports", async () => {
  const require = createRequire(import.meta.url)
  const rulesPath = require.resolve("../eslint-rules/index.js")
  const cachedModule = require.cache[rulesPath]
  const originalRules = cachedModule.exports
  const staleRules = { ...originalRules }
  delete staleRules["no-pointless-prop"]
  cachedModule.exports = staleRules

  try {
    const [result] = await new ESLint().lintText(
      'import { usePlaylist } from "@/hooks/usePlaylist"; function Example({ path }) { const slug = path.trim(); usePlaylist(slug); return <div /> }',
      { filePath: "components/Example.tsx" },
    )
    assert.ok(result.messages.some(message => message.ruleId === "local-rules/no-pointless-prop" && message.severity === 1))
  } finally {
    cachedModule.exports = originalRules
  }
})
