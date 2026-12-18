"use strict"

// `no-unused-vars`'s `argsIgnorePattern: "^_"` exists for POSITIONAL params
// (array destructuring, or a param before another one you DO need) where omitting it outright would shift the
// slot. Object destructuring has no such constraint - any key you don't use can simply not be
// listed, so a renamed-to-`_xxx`-and-never-read object property is always removable weight,
// never a case where the underscore was actually necessary.
// Bad:
//   export function EnvironmentVariables({ onNext, onBack: _onBack }: EnvironmentVariablesProps) {
//     return <button onClick={onNext}>Next</button>
//   }
//   const { keyboardNavigationText: _keyboardNavigationText = "" } = props
// Good:
//   export function EnvironmentVariables({ onNext }: EnvironmentVariablesProps) {
//     return <button onClick={onNext}>Next</button>
//   }
//   // (the "keyboardNavigationText" key just isn't listed at all)
//
// NOT a violation - "extract key to exclude it from a rest spread" is a real, independent reason
// to destructure a property you never read: "const { id: _unusedId, ...rest } = obj" pulls "id"
// OUT of "rest" on purpose, regardless of whether "_unusedId" itself ever gets used. Any
// ObjectPattern with a RestElement among its properties is skipped entirely for this reason - see
// "const { __latest, ...rest } = thread" (useEmailsStore.ts) and
// "const { id: _unusedId, created_at: _unusedCreatedAt, ...outreachedBase } = initialOutreachedJSON"
// (upsertOutreachedBatchFn.ts), both real cases found while building this rule.
// Returns the owning `Property` node for an object-destructured binding - handles both the bare
// case (`{ onBack: _onBack }`) and one with a default value (`{ isEnabled: _isEnabled = true }`,
// where the Identifier's immediate parent is an AssignmentPattern, one level further from the
// Property than the bare case) - or null when this Identifier isn't an object-destructure key at
// all (e.g. an ArrayPattern element, where an underscore placeholder IS the legitimate way to skip
// a position, or an ordinary function param/variable, which isn't destructuring anything).
function findDestructuredProperty(definitionName) {
  const immediateParent = definitionName.parent
  if (immediateParent.type === "Property" && !immediateParent.computed && immediateParent.parent.type === "ObjectPattern") {
    return immediateParent
  }
  if (
    immediateParent.type === "AssignmentPattern" &&
    immediateParent.left === definitionName &&
    immediateParent.parent.type === "Property" &&
    !immediateParent.parent.computed &&
    immediateParent.parent.parent.type === "ObjectPattern"
  ) {
    return immediateParent.parent
  }
  return null
}

module.exports = {
  "no-unused-underscore-destructure": {
    meta: {
      type: "problem",
      fixable: "code",
      docs: {
        description: "disallow an unused, underscore-renamed object-destructured property - remove the key instead of prefixing it",
      },
      schema: [],
      messages: {
        unusedUnderscoreDestructure:
          'Unused destructured property "{{name}}" - object destructuring doesn\'t need a placeholder for keys you don\'t use. Remove "{{name}}" from the pattern instead of prefixing it with "_".',
      },
    },
    create(context) {
      return {
        Program() {
          const scopeManager = context.sourceCode.scopeManager

          for (const scope of scopeManager.scopes) {
            for (const variable of scope.variables) {
              if (variable.name.length <= 1 || !variable.name.startsWith("_")) continue
              // A default value ("{ isEnabled: _isEnabled = true }") creates a WRITE-only
              // reference at the destructuring site itself - that's not a real usage, so only an
              // actual READ reference counts as "used".
              if (variable.references.some(reference => reference.isRead())) continue

              const property = variable.defs.map(def => findDestructuredProperty(def.name)).find(Boolean)
              if (!property) continue

              const objectPattern = property.parent
              const properties = objectPattern.properties
              if (properties.some(other => other.type === "RestElement")) continue

              context.report({
                node: property,
                messageId: "unusedUnderscoreDestructure",
                data: { name: variable.name },
                fix(fixer) {
                  // Removing the ONLY property would leave a bare "{}" pattern - that's a bigger
                  // structural call (is the destructuring itself even needed?) than this rule
                  // should make on its own, so it's warn-only in that one case.
                  if (properties.length === 1) return null
                  const index = properties.indexOf(property)
                  if (index === properties.length - 1) {
                    return fixer.removeRange([properties[index - 1].range[1], property.range[1]])
                  }
                  return fixer.removeRange([property.range[0], properties[index + 1].range[0]])
                },
              })
            }
          }
        },
      }
    },
  },
}
