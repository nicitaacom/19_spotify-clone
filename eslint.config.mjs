import { createRequire } from "node:module"
import { defineConfig, globalIgnores } from "eslint/config"
import nextVitals from "eslint-config-next/core-web-vitals"
import nextTs from "eslint-config-next/typescript"

import jsonProcessors from "./eslint-rules/json-processor.js"

// ESLint reloads this flat config in the editor, but Node can still hold the previous rule list.
const require = createRequire(import.meta.url)
const localRulesPath = require.resolve("./eslint-rules/index.js")
delete require.cache[localRulesPath]
const localRules = require(localRulesPath)

// One plugin object, reused by every block below. eslint 9.17 rejects a second block that
// redefines "local-rules" with a different object, so the identity has to be shared.
const localPlugin = { rules: localRules, processors: jsonProcessors }

// Custom rules live in eslint-rules/*.js, registered as local-rules/<id> below.
const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // .open-next/** is the Cloudflare build output (bundled vendor JS) - linting it produced 23057 of
  // the repo's 23123 problems and nothing actionable, since none of it is hand-written.
  // eslint-rules/** is tool code, not source, so it is not a lint target either.
  globalIgnores([".next/**", ".open-next/**", "out/**", "build/**", "next-env.d.ts", "eslint-rules/**", "**/.env.local", "**/.env.local.*"]),
  {
    files: ["**/*.{js,mjs,cjs,ts,tsx}"],
    plugins: { "local-rules": localPlugin },
    rules: {
      "local-rules/no-call-result-call": "error",
      "local-rules/no-fn-call-in-condition": "warn",
      "local-rules/no-complex-nested-conditions": "warn",
      "local-rules/no-component-factory": "warn",
      "local-rules/no-effect-in-large-component": "warn",
      "local-rules/prefer-early-return": "warn",
    },
  },
  {
    files: ["**/*.{js,jsx,mjs,cjs,ts,tsx}"],
    plugins: { "local-rules": localPlugin },
    rules: {
      "local-rules/no-pointless-prop": "warn",
      "local-rules/no-endless-consts-fns-blob": "warn",
      "local-rules/use-smth-hook": "warn",
    },
  },
  {
    files: ["eslint.config.mjs"],
    plugins: { "local-rules": localPlugin },
    rules: { "local-rules/no-pointless-folder": "warn" },
  },
  {
    files: ["**/*.ts", "**/*.tsx"],
    plugins: {
      "local-rules": localPlugin,
    },
    rules: {
      "local-rules/envs-order": "warn",
      "local-rules/no-defined-unused-envs": "warn",
      "local-rules/no-undefined-used-envs": "warn",
      "local-rules/no-void-only-jsx-handler": "error",
      "local-rules/no-inline-on-click": "warn",
      "local-rules/no-zustand-get-state-in-condition": "warn",
      // "Failed to fetch file list (500)", "Audio failed for ... Error: 2" - a message has to name what failed,
      // what the user lost and what to do now
      "local-rules/no-vague-error-msg": "warn",

      // a leading _ is this project's marker for a parameter kept only to hold the shared call shape
      // (e.g. assertBackupAccess(_userId, _admin) in app/features/backup/backupConfig.ts)
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_" }],
    },
  },
  {
    // client code only - a route handler's own request.json() reads what the browser sent, never an HTML page
    files: [
      "components/**/*.{ts,tsx}",
      "hooks/**/*.{ts,tsx}",
      "libs/**/*.{ts,tsx}",
      "providers/**/*.{ts,tsx}",
      "app/(site)/**/*.{ts,tsx}",
      "app/features/**/*.{ts,tsx}",
    ],
    rules: {
      // response.json() on an HTML page (an error page, a sign-in redirect) put the parser's own words on screen:
      // Unexpected token '<', "<!DOCTYPE "... is not valid JSON (TODO/Screenshot_20261018-181716.png)
      "no-restricted-syntax": [
        "warn",
        {
          selector: "CallExpression[callee.property.name='json'][arguments.length=0]",
          message: "Read the body with readJsonBody(response, action) from libs/errorText.ts - response.json() on an HTML page shows \"Unexpected token '<'\" to the user.",
        },
      ],
    },
  },
  {
    // package.json is not JavaScript, so the local `json` processor puts it in parentheses first -
    // that makes it one object expression espree reads, with every line number unchanged.
    files: ["package.json"],
    plugins: {
      "local-rules": localPlugin,
    },
    processor: "local-rules/json",
  },
  {
    // A processor hands eslint its output as a virtual file named "package.json/0.js", and config is
    // resolved by THAT name - so the rule is switched on here, not on the entry above. Getting this
    // wrong is silent: eslint reports the file as linted with zero messages and the rule never runs.
    files: ["**/package.json/*.js"],
    plugins: {
      "local-rules": localPlugin,
    },
    rules: {
      "local-rules/no-unused-dependencies": "warn",
      // the json processor wraps package.json in "(...)" to make it a valid expression for espree -
      // that's always a bare expression by construction, so this generic TS rule always misfires here
      "@typescript-eslint/no-unused-expressions": "off",
    },
  },
])

export default eslintConfig
