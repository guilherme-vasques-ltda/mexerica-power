import { dropUnsavedText, keepUnsavedText, readUnsavedText } from '../../unsaved-text/kept.ts'

import type { ProjectRule, RuleExpiry } from '../../../../shared/mexerica/project-home'

/** What was typed, and the rule as it was when the typing began. */
type RuleDraft = { text: string; expiry: RuleExpiry | null; from?: ProjectRule }

// By account, team, project and rule, on this computer only: it never reaches the server.
const drafts = new Map<string, RuleDraft>()

export const ruleDraftKey = (...parts: string[]) => JSON.stringify(['rule', ...parts])
export const readRuleDraft = (key: string) =>
  drafts.get(key) ?? (readUnsavedText(key) as RuleDraft | undefined)

export function dropRuleDraft(key: string) {
  drafts.delete(key)
  dropUnsavedText(key)
}

export function keepRuleDraft(key: string, draft: RuleDraft) {
  drafts.set(key, draft)
  keepUnsavedText(key, draft)
}

export const sameRule = (a?: ProjectRule, b?: ProjectRule) =>
  a?.text === b?.text &&
  a?.expiry?.date === b?.expiry?.date &&
  a?.expiry?.timeZone === b?.expiry?.timeZone
