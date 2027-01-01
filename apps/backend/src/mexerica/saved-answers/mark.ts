import type { SavedAnswerView } from './view'

/** What the person is shown of an answer the Agent used. */
export type UsedAnswer = Omit<SavedAnswerView, 'canManage'>

/** Names stay out of the stored copy: the app reads them from the team, so none outlives its account. */
export const nameless = ({ keptBy, editedBy, ...answer }: UsedAnswer): UsedAnswer => ({
  ...answer,
  keptBy: { userId: keptBy.userId },
  ...(editedBy ? { editedBy: { userId: editedBy.userId } } : {}),
})

/** The mark as a stored post keeps it: on a Bot's post, and only what this server wrote. */
export function keptUsedAnswers(metadata: { source?: unknown; usedAnswers?: unknown }): {
  usedAnswers?: UsedAnswer[]
} {
  const { source, usedAnswers } = metadata

  return source === 'agent.thread' && Array.isArray(usedAnswers) && usedAnswers.length > 0
    ? { usedAnswers: usedAnswers as UsedAnswer[] }
    : {}
}

/** A stored call's result without those names, however its runtime wrapped the tool's JSON. */
export function namelessResult(output: unknown): unknown {
  if (typeof output === 'string') {
    if (!output.includes('savedAnswer')) return output
    try {
      return JSON.stringify(namelessResult(JSON.parse(output)))
    } catch {
      return undefined
    }
  }
  if (Array.isArray(output)) return output.map(namelessResult)
  if (!output || typeof output !== 'object') return output

  return Object.fromEntries(
    Object.entries(output).map(([key, value]) => [
      key,
      key === 'savedAnswer' && value && typeof value === 'object'
        ? nameless(value as UsedAnswer)
        : namelessResult(value),
    ]),
  )
}
