"use strict"

// This project's own eslint rules, handed to eslint.config.mjs as the "local-rules" plugin. Each
// rule file exports { "<rule-id>": { meta, create } }, so spreading them here registers the id.
module.exports = {
  // file name differs from the rule id ("envs-order") on purpose - see the header of vars-order.js
  ...require("./vars-order"),
  // same here - the rule id is "no-defined-unused-envs", see the header of unused-declared-vars.js
  ...require("./unused-declared-vars"),
  ...require("./no-undeclared-envs"),
  ...require("./no-void-only-jsx-handler"),
  ...require("./no-call-result-call"),
  ...require("./no-fn-call-in-condition"),
  ...require("./no-complex-nested-conditions"),
  ...require("./no-component-factory"),
  ...require("./no-effect-in-large-component"),
  ...require("./no-pointless-prop"),
  ...require("./no-pointless-folder"),
  ...require("./no-endless-consts-fns-blob"),
  ...require("./use-smth-hook"),
  ...require("./obvious/prefer-early-return"),
  ...require("./no-inline-on-click"),
  ...require("./no-zustand-get-state-in-condition"),
  // copied from outreach-tool, plus toast.error("...") - see the header of no-vague-error-msg.js
  ...require("./no-vague-error-msg"),
  // runs on package.json through ./json-processor.js
  ...require("./no-unused-dependencies"),
}
