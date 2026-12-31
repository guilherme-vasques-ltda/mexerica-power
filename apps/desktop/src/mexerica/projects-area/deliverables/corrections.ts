// The corrections of a deliverable (MEP-2646) as the server sends them and as the app calls them.
// What does not fit is dropped; nothing here decides that a problem is fixed.
import { useMutation, useQuery } from '@tanstack/react-query'

import { toast } from '../../../components/ui/toast'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { ProjectBridgeError, projectRequest as request } from '../project-bridge'

import { isDeliverableForbidden, isDeliverableMissing } from './client'
import { parseSource } from './parse'
import { deliverableKeys, useDeliverableCorrectionsEnabled } from './queries'

import type { DeliverableSource } from './contract'

export type CorrectionEvent = {
  action: 'opened' | 'suggested' | 'confirmed' | 'reopened'
  revision: number
  by: DeliverableSource
  at: string
}

export type Correction = {
  id: string
  commentId: string | null
  text: string
  status: 'open' | 'confirmed'
  openedRevision: number
  /** The version that may have fixed it, when someone or an Agent pointed to one. */
  candidate: number | null
  /** The version a person checked. */
  confirmed: number | null
  history: CorrectionEvent[]
  sequence: number
}

/** The version the problem was last seen in: where it was reported or, later, reopened. */
export const seenRevision = (row: Correction): number =>
  row.history.findLast((event) => event.action === 'reopened')?.revision ?? row.openedRevision

const ACTIONS = new Set<unknown>(['opened', 'suggested', 'confirmed', 'reopened'])

const isCount = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) > 0

const rowsOf = (value: unknown): unknown[] => {
  const items = (value as { items?: unknown } | null)?.items

  return Array.isArray(items) ? items : []
}

function parseEvent(value: unknown): CorrectionEvent[] {
  const event = value as Partial<CorrectionEvent> | null
  const by = parseSource(event?.by)

  if (!event || !by || !ACTIONS.has(event.action) || !isCount(event.revision)) return []

  return [
    {
      action: event.action!,
      revision: event.revision,
      by,
      at: typeof event.at === 'string' ? event.at : '',
    },
  ]
}

export function parseCorrections(value: unknown): Correction[] {
  return rowsOf(value).flatMap((entry) => {
    const row = entry as Record<string, unknown> | null
    const revisionOf = (field: unknown) => {
      const revision = (field as { revision?: unknown } | null)?.revision

      return isCount(revision) ? revision : null
    }

    if (
      typeof row?.id !== 'string' ||
      typeof row.text !== 'string' ||
      (row.status !== 'open' && row.status !== 'confirmed') ||
      !isCount(row.openedRevision) ||
      !isCount(row.sequence)
    )
      return []

    return [
      {
        id: row.id,
        commentId: typeof row.commentId === 'string' ? row.commentId : null,
        text: row.text,
        status: row.status,
        openedRevision: row.openedRevision,
        candidate: revisionOf(row.candidate),
        confirmed: revisionOf(row.confirmation),
        history: Array.isArray(row.history) ? row.history.flatMap(parseEvent) : [],
        sequence: row.sequence,
      },
    ]
  })
}

const NONE: ReadonlyMap<string, number> = new Map()

export const parseOpenCounts = (value: unknown): ReadonlyMap<string, number> =>
  new Map(
    rowsOf(value).flatMap((entry) => {
      const row = entry as { deliverableId?: unknown; open?: unknown } | null

      return typeof row?.deliverableId === 'string' && isCount(row.open)
        ? [[row.deliverableId, row.open] as const]
        : []
    }),
  )

/** How many corrections each deliverable of the project still has open; empty while unknown. */
export function useOpenCorrections(teamId: string, projectId: string) {
  const enabled = useDeliverableCorrectionsEnabled(teamId)
  const userId = useCurrentUser()?.id ?? ''
  const query = useQuery(
    {
      queryKey: [...deliverableKeys.corrections(teamId, userId, projectId), 'open'],
      queryFn: async () =>
        parseOpenCounts(await request(teamId, { kind: 'openCorrections', projectId })),
      enabled: enabled && Boolean(userId),
      refetchInterval: 60_000,
    },
    queryClient,
  )

  return (enabled && !query.isError && query.data) || NONE
}

/** Whether the server said the person may not read this, unlike a failure that passes. */
export const isAccessLost = (error: unknown): boolean =>
  isDeliverableMissing(error) ||
  isDeliverableForbidden(error) ||
  (error instanceof ProjectBridgeError && error.status === 401)

type Report = { id: string; text: string } | { id: string; commentId: string }
type Decision = { row: Correction; revision: number }

function failed(error: unknown) {
  const code = error instanceof ProjectBridgeError ? error.code : undefined

  if (code === 'correction_changed')
    toast.error(t('This correction changed elsewhere. Look at it again.'))
  else if (code === 'version_before_problem')
    toast.error(t('This version is older than the problem.'))
  else if (code === 'version_unavailable') toast.error(t('Could not load this version'))
  else if (isDeliverableForbidden(error)) toast.error(t('You cannot change this deliverable.'))
  else toast.apiError(t('Could not save the correction'), error)
}

export function useCorrections(teamId: string, projectId: string, deliverableId: string) {
  const enabled = useDeliverableCorrectionsEnabled(teamId)
  const userId = useCurrentUser()?.id ?? ''
  const key = deliverableKeys.corrections(teamId, userId, projectId)
  const place = { projectId, deliverableId }
  const list = useQuery(
    {
      queryKey: [...key, deliverableId],
      queryFn: async () => {
        const answer = await request(teamId, { kind: 'corrections', ...place })
        const may = answer as { canReport?: unknown; canConfirm?: unknown } | null

        return {
          items: parseCorrections(answer),
          canReport: may?.canReport === true,
          canConfirm: may?.canConfirm === true,
        }
      },
      enabled: enabled && Boolean(userId),
      refetchInterval: 60_000,
    },
    queryClient,
  )
  const options = {
    onError: failed,
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  }
  const report = useMutation(
    {
      mutationFn: (input: Report) =>
        request(teamId, { kind: 'reportCorrection', ...place, ...input }),
      ...options,
    },
    queryClient,
  )
  const suggest = useMutation(
    {
      mutationFn: ({ row, revision }: Decision) =>
        request(teamId, { kind: 'suggestCorrection', ...place, correctionId: row.id, revision }),
      ...options,
    },
    queryClient,
  )
  const confirm = useMutation(
    {
      mutationFn: ({ row, revision }: Decision) =>
        request(teamId, {
          kind: 'confirmCorrection',
          ...place,
          correctionId: row.id,
          revision,
          expectedSequence: row.sequence,
        }),
      ...options,
    },
    queryClient,
  )
  const reopen = useMutation(
    {
      mutationFn: (row: Correction) =>
        request(teamId, {
          kind: 'reopenCorrection',
          ...place,
          correctionId: row.id,
          expectedSequence: row.sequence,
        }),
      ...options,
    },
    queryClient,
  )

  // Lost access hides everything; a passing failure keeps what the person was reading.
  const data = enabled && !isAccessLost(list.error) ? list.data : undefined

  return {
    enabled,
    list,
    loaded: data !== undefined,
    items: data?.items ?? [],
    canReport: data?.canReport === true,
    canConfirm: data?.canConfirm === true,
    report,
    suggest,
    confirm,
    reopen,
    busy: report.isPending || suggest.isPending || confirm.isPending || reopen.isPending,
  }
}
