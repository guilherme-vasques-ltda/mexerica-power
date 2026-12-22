import type { SkillScope } from '../api'

// A skill opened from ⌘K: Settings starts on the tab that has it, while it still filters by it.
let asked: { name: string; scope: SkillScope } | undefined

export function askSkillScope(name: string, scope: SkillScope) {
  asked = { name, scope }
}

export const skillScopeFor = (filter: string): SkillScope =>
  asked && asked.name === filter ? asked.scope : 'team'
