// MEP-2636: the waits this person follows in a chat. An older server answers 404: no card.
import { queryOptions } from '@tanstack/react-query'

import { queryKeys } from '../../lib/query/keys.ts'
import { ProjectBridgeError, projectRequest } from '../projects-area/project-bridge.ts'
import {
  CONFIRMATION_WAIT_STATUSES,
  isConfirmationLink,
  isConfirmationReference,
  isWorkflowId,
  isWorkflowProjectId,
} from '../projects-area/workflows/model.ts'

import type { FollowedConfirmation } from '../projects-area/workflows/model.ts'

const POLL_MS = 10_000
const STATUSES = [...CONFIRMATION_WAIT_STATUSES, 'used'] as const

const record = (value: unknown) =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value : null)

function parseWait(value: unknown): FollowedConfirmation | null {
  const row = record(value)
  const status = STATUSES.find((candidate) => candidate === row?.status)
  const stageTitle = text(row?.stageTitle)
  const workflowName = text(row?.workflowName)

  if (
    !row ||
    !status ||
    !stageTitle ||
    !workflowName ||
    !isWorkflowId(row.runId) ||
    !isWorkflowProjectId(row.projectId) ||
    !isConfirmationReference(row.reference)
  )
    return null
  const deadline = text(row.deadline)

  return {
    runId: row.runId,
    projectId: row.projectId,
    stageTitle,
    workflowName,
    status,
    reference: row.reference,
    source: text(row.source),
    instruction: text(row.instruction),
    link: isConfirmationLink(row.link) ? row.link : null,
    deadline: deadline && Number.isFinite(Date.parse(deadline)) ? deadline : null,
    nextStage: text(row.nextStage),
  }
}

export function parseConfirmationWaits(value: unknown) {
  const data = record(value)
  const rows = Array.isArray(data?.waits) ? data.waits : []

  return {
    waits: rows.flatMap((row: unknown) => parseWait(row) ?? []),
    upcoming: data?.upcoming === true,
  }
}

/** The server said this person may not read it: what was shown before has to go. */
export const isRefused = (error: unknown) =>
  error instanceof ProjectBridgeError && (error.status === 403 || error.status === 404)

export const confirmationWaitsQuery = (teamId: string, userId: string, sessionId: string) =>
  queryOptions({
    queryKey: [
      ...queryKeys.team(teamId),
      'mexerica-confirmation-waits',
      userId,
      sessionId,
    ] as const,
    queryFn: async () =>
      parseConfirmationWaits(
        await projectRequest(teamId, { kind: 'confirmationWaits', sessionId }),
      ),
    staleTime: 0,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    // Short only while something may change by itself.
    refetchInterval: (query) =>
      !isRefused(query.state.error) &&
      (query.state.data?.upcoming ||
        query.state.data?.waits.some(
          (row) => row.status === 'waiting' || row.status === 'received',
        ))
        ? POLL_MS
        : false,
  })
