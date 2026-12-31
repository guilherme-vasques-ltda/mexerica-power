import { hashKey, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { isAccountGone, isNetworkError, parseAtlasError } from '../../api/errors'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { capyReason } from './personal-capy-failure'
import { root, trackCapyRead } from './personal-capy-health'
import { nextCapyPage, previousCapyPage } from './personal-capy-session'

import type { BridgeOp } from '../../../shared/mexerica/bot-bridge'
import type { CapyLinkSource } from '../../../shared/mexerica/personal-capy-contract'
import type { useSharedTaskScope } from '../shared-tasks/useSharedTasks'

export { root }

export type Scope = NonNullable<ReturnType<typeof useSharedTaskScope>> & {
  connectionVersion: number
}
type Operation = Extract<
  BridgeOp,
  { kind: `capy-${string}` | 'capabilities' | 'agent-connect' | 'agent-disconnect' }
>
export type ReadOp = Exclude<
  Operation,
  { kind: 'capy-send' | 'capy-link' | 'agent-connect' | 'agent-disconnect' }
>
export type Status = 'working' | 'waiting' | 'idle' | 'failed' | 'archived' | 'done'
export type Front = { id: string; title: string; status: Status }
export type Captain = {
  id: string
  name: string
  description: string
  status: Status
  projectId: string | null
  /** Absent for a preset face and on an older server: draw the Capy mark. */
  face?: { emoji: string; background?: string }
}
export type Catalog =
  | { connected: false }
  | {
      connected: true
      revision: string
      items: Captain[]
      chosen: Captain[]
      cursor: string | null
    }
export type CapyTree =
  | { connected: false }
  | {
      connected: true
      revision: string
      links: { source: CapyLinkSource; sourceId: string; mexericaProject: string }[]
      captains: (Captain & { mexericaProject: string })[]
    }
export type CapySources = { projects: { id: string; name: string }[]; captains: Captain[] }
export type History = {
  captain: Captain
  items: { id: string; source: 'user' | 'assistant'; text: string }[]
  cursor: string | null
  beforeCursor: string | null
}

function temporaryFailure(error: unknown) {
  const { code, message } = parseAtlasError(error)

  if (code) return code === 'bridge_temporary'

  return (
    !isAccountGone(error) &&
    (isNetworkError(error) || /HTTP (?:5\d\d|429)\b|offline|timeout/iu.test(message))
  )
}

export async function call<T>(scope: Scope, op: Operation): Promise<T> {
  const invoke = window.api.mexericaBotBridge

  if (!invoke) throw new Error('Bridge unavailable')

  try {
    return (await invoke(scope.teamId, op, {
      userId: scope.userId,
      epoch: scope.epoch,
    })) as T
  } catch (error) {
    const { code, message } = parseAtlasError(error)

    if (
      (op.kind === 'capy-send' || op.kind === 'capy-link') &&
      (isAccountGone(error) ||
        [
          'agent_unauthorized',
          'bridge_unavailable',
          'bridge_session_required',
          'unauthorized',
          'forbidden',
        ].includes(code ?? '') ||
        /HTTP (401|403|404)\b/u.test(message))
    )
      void queryClient.resetQueries({ queryKey: root(scope) })
    throw error
  }
}

/** The newest attempt of each read, dated only if it got an answer: a failed one reads on focus. */
const newestReads = new Map<string, { answeredAt?: number }>()
const FOCUS_QUIET_MS = 5000

export function useCapy<T>(scope: Scope | null, op: ReadOp, enabled = true) {
  const key = [...root(scope), op]
  // A page of older messages changes rarely; the latest one is what a person waits on.
  const pollEvery = op.kind === 'capy-history' && op.before ? 60_000 : 15_000

  return useQuery<T>(
    {
      queryKey: key,
      queryFn: async () => {
        if (!scope) throw new Error('Missing account')
        const health = trackCapyRead(scope, op)
        const attempt: { answeredAt?: number } = {}

        newestReads.set(hashKey(key), attempt)

        try {
          const data = await call<T>(scope, op)

          health.succeeded(data)
          attempt.answeredAt = Date.now()

          return data
        } catch (error) {
          health.failed(error)
          const previous = queryClient.getQueryState<T>(key)

          if (
            temporaryFailure(error) &&
            previous?.status === 'success' &&
            previous.data !== undefined
          )
            return previous.data
          throw error
        }
      },
      enabled: Boolean(enabled && scope && window.api?.mexericaBotBridge),
      retry: false,
      networkMode: 'always',
      gcTime: 0,
      staleTime: 0,
      // Only a new key fixes a refused one, and polling would clear what is being pasted.
      refetchInterval: ({ state }) =>
        capyReason(state.error) !== 'key_refused' &&
        (op.kind !== 'capabilities' || (state.status === 'error' && temporaryFailure(state.error)))
          ? pollEvery
          : false,
      refetchOnWindowFocus: ({ queryHash }) =>
        Date.now() - (newestReads.get(queryHash)?.answeredAt ?? 0) < FOCUS_QUIET_MS
          ? false
          : 'always',
      refetchOnReconnect: 'always',
    },
    queryClient,
  )
}

export const statusText = (status: Status) => {
  switch (status) {
    case 'working':
      return t('Working')
    case 'waiting':
      return t('Waiting')
    case 'idle':
      return t('Idle')
    case 'archived':
      return t('Archived')
    case 'failed':
      return t('Failed')
    case 'done':
      return t('Done')
  }
}

export function useCapyPages() {
  const [pages, setPages] = useState<(string | undefined)[]>([undefined])

  return {
    cursor: pages.at(-1),
    canBack: pages.length > 1,
    back: () => setPages(previousCapyPage),
    canNext: (cursor: string) => !pages.includes(cursor),
    next: (cursor: string) => setPages((current) => nextCapyPage(current, cursor)),
  }
}
