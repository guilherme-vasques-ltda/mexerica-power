// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { buildCron, parseCron } from '../../views/triggers/cron.ts'

import type { AutomationSuggestion } from '../../../shared/mexerica/automation-draft.ts'
import type { NewAutomationDraft } from './newAutomation.ts'

export type SuggestedField = 'name' | 'instructions' | 'time' | 'days'

const schedule = (draft: NewAutomationDraft) => {
  const parsed = parseCron(draft.expression)

  return parsed.kind === 'at-time' ? parsed : undefined
}

export function editedSuggestionFields(
  before: NewAutomationDraft,
  next: Partial<NewAutomationDraft>,
): SuggestedField[] {
  const fields: SuggestedField[] = []

  if (next.name !== undefined) fields.push('name')
  if (next.instructions !== undefined) fields.push('instructions')
  if (next.expression !== undefined && next.expression !== before.expression) {
    const from = schedule(before)
    const to = schedule({ ...before, ...next })

    if (!from || !to || from.hour !== to.hour || from.minute !== to.minute) fields.push('time')
    if (!from || !to || from.days.join() !== to.days.join()) fields.push('days')
  }

  return fields
}

/** A schedule suggestion can change only the hour or only the weekdays. Destination is never part of it. */
export function applyAutomationSuggestion(
  draft: NewAutomationDraft,
  suggestion: AutomationSuggestion,
  edited: ReadonlySet<SuggestedField>,
) {
  const next = { ...draft }
  const filled: SuggestedField[] = []

  for (const field of ['name', 'instructions'] as const) {
    const value = suggestion[field]

    if (!value || edited.has(field)) continue
    next[field] = value
    filled.push(field)
  }
  const at = schedule(draft)

  if (at) {
    if (suggestion.hour !== undefined && suggestion.minute !== undefined && !edited.has('time')) {
      at.hour = suggestion.hour
      at.minute = suggestion.minute
      filled.push('time')
    }
    if (suggestion.days && !edited.has('days')) {
      at.days = [...new Set(suggestion.days)]
      filled.push('days')
    }
    if (filled.includes('time') || filled.includes('days')) next.expression = buildCron(at)
  }

  return { next, filled }
}
