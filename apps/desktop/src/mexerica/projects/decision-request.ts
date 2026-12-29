import { DECISION_ID } from '../../../shared/mexerica/project-decisions.ts'

import type { DecisionRequest } from '../../../shared/mexerica/project-decisions.ts'
import type { ProjectHttpRequest } from './http-request.ts'

export function isDecisionRequest(
  value: { kind: string } | null | undefined,
): value is DecisionRequest {
  return (
    value?.kind === 'decisions' ||
    value?.kind === 'decision' ||
    value?.kind === 'decisionPreview' ||
    value?.kind === 'decisionConfirm'
  )
}

function projectId(value: string) {
  if (typeof value !== 'string' || !DECISION_ID.test(value))
    throw new Error('Invalid project or decision ID')

  return value
}

export function decisionRequest(base: string, op: DecisionRequest): ProjectHttpRequest {
  switch (op.kind) {
    case 'decisions':
      return { method: 'GET', path: `${base}/${projectId(op.projectId)}/decisions` }
    case 'decision':
      return {
        method: 'GET',
        path: `${base}/${projectId(op.projectId)}/decisions/${projectId(op.decisionId)}${op.history === true ? '?history=true' : ''}`,
      }
    case 'decisionPreview':
      return {
        method: 'POST',
        path: `${base}/${projectId(op.projectId)}/decisions/preview`,
        body: op.proposal,
      }
    case 'decisionConfirm':
      return {
        method: 'POST',
        path: `${base}/${projectId(op.projectId)}/decisions/confirm`,
        body: { proposal: op.proposal, receipt: op.receipt },
      }
  }
}
