import type { SkillScope } from '../api'

// A skill opened from ⌘K: Settings starts on the tab that has it, while it still filters by it.
let asked: { name: string; scope: SkillScope } | undefined

export function askSkillScope(name: string, scope: SkillScope) {
  asked = { name, scope }
}

/** Opens the whole Skills list on this scope, once: the next visit starts on Team again. */
export const askSkillList = (scope: SkillScope) => askSkillScope('', scope)

export function skillScopeFor(filter: string): SkillScope {
  const scope = asked?.name === filter ? asked.scope : 'team'

  // React may run the first render twice; both must read the same answer.
  if (filter === '')
    queueMicrotask(() => {
      if (asked?.name === '') asked = undefined
    })

  return scope
}
