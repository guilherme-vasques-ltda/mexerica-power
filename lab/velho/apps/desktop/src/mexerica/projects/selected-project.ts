// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { ProjectHttpRequest } from './http-request.ts'

export const SELECTION_LIMITS = {
  excerpts: 8,
  excerpt: 4_000,
  decision: 500,
  name: 80,
  objective: 8_000,
}
export type SelectedExcerpt = { messageId: string; excerpt: string; decision: string }
export type SelectedProjectDraft = {
  attemptId: string
  sessionId: string
  name: string
  objective: string
  selections: SelectedExcerpt[]
}

function text(value: unknown, max: number): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max)
    throw new Error('Invalid project selection')

  return value.trim()
}

/** Main builds the destination and carries only the fields of the reviewed draft. */
export function selectedProjectRequest(
  base: string,
  draft: SelectedProjectDraft,
): ProjectHttpRequest {
  const limit = SELECTION_LIMITS
  const attemptId = text(draft?.attemptId, 36)

  if (
    !/^[a-f0-9-]{36}$/u.test(attemptId) ||
    !Array.isArray(draft.selections) ||
    !draft.selections.length ||
    draft.selections.length > limit.excerpts
  )
    throw new Error('Invalid project selection')

  return {
    method: 'POST',
    path: base + '/from-selection',
    body: {
      attemptId,
      sessionId: text(draft.sessionId, 256),
      name: text(draft.name, limit.name),
      objective: text(draft.objective, limit.objective),
      selections: draft.selections.map((item) => ({
        messageId: text(item?.messageId, 256),
        excerpt: text(item?.excerpt, limit.excerpt),
        decision: text(item?.decision, limit.decision),
      })),
    },
  }
}
