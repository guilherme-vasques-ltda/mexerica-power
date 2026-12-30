import type { ProjectRule, RuleExpiry } from '../../../../shared/mexerica/project-home'

/** What was typed, and the rule as it was when the typing began. */
type RuleDraft = { text: string; expiry: RuleExpiry | null; from?: ProjectRule }

// In memory only, by account, team, project and rule: it never reaches disk or the server.
const drafts = new Map<string, RuleDraft>()

export const ruleDraftKey = (...parts: string[]) => JSON.stringify(parts)
export const readRuleDraft = (key: string) => drafts.get(key)
export const dropRuleDraft = (key: string) => drafts.delete(key)
export const keepRuleDraft = (key: string, draft: RuleDraft) => drafts.set(key, draft)

export const sameRule = (a?: ProjectRule, b?: ProjectRule) =>
  a?.text === b?.text &&
  a?.expiry?.date === b?.expiry?.date &&
  a?.expiry?.timeZone === b?.expiry?.timeZone
