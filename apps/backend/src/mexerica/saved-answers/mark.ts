import type { SavedAnswerView } from './view'

/** What the person is shown of an answer the Agent used. */
export type UsedAnswer = Omit<SavedAnswerView, 'canManage'>

/** The mark as a stored post keeps it: on a Bot's post, and only what this server wrote. */
export function keptUsedAnswers(metadata: { source?: unknown; usedAnswers?: unknown }): {
  usedAnswers?: UsedAnswer[]
} {
  const { source, usedAnswers } = metadata

  return source === 'agent.thread' && Array.isArray(usedAnswers) && usedAnswers.length > 0
    ? { usedAnswers: usedAnswers as UsedAnswer[] }
    : {}
}
