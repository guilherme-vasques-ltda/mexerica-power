// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { api } from '../../api'
import { isConversationUnavailable } from '../../api/errors'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { keptChatsQuery } from '../../mexerica/kept-chats/keptChats'
import { forgetKind, keepKind, keptKind } from '../../mexerica/opening/kept'

import { afterFailedCheck } from './channelKindRetry'

import type { AgentConversation } from '../../api'

// What is known to be a channel, so opening one never shows an agent first.
const known = new Map<string, boolean>()

/**
 * A session whose kind is known before any list has it: a channel just created,
 * or a conversation the agent panel itself reports, which is never a channel.
 */
export function markChannel(sessionId: string, channel = true) {
  known.set(sessionId, channel)
}

function seen(teamId: string, sessionId: string): boolean | undefined {
  if (known.has(sessionId)) return known.get(sessionId)
  const listed = queryClient
    .getQueryData<AgentConversation[]>(queryKeys.agentSessions(teamId))
    ?.find((conversation) => conversation.sessionId === sessionId)

  return listed ? listed.kind === 'channel' : undefined
}

const failures = new Map<string, number>()
// With the chat already on screen, the question waits for the connection without hurry.
const ASK_AGAIN_MS = 15_000

/**
 * Whether a session is a channel: from what is cached or an opening before kept, else from its detail.
 * Undefined while unknown, so the caller shows neither view: a channel opened
 * as an agent would offer a composer that talks to no agent.
 */
export function useIsChannel(
  teamId: string | undefined,
  sessionId: string | null | undefined,
): boolean | undefined {
  const [attempt, setAttempt] = useState(0)
  const sure = teamId && sessionId ? seen(teamId, sessionId) : false
  const remembered = sessionId && sure === undefined ? keptKind(sessionId) : undefined
  const { data: rows } = useQuery(
    {
      ...keptChatsQuery(teamId ?? ''),
      enabled: Boolean(teamId) && sure === undefined && remembered === undefined,
    },
    queryClient,
  )
  const row =
    sure === undefined ? rows?.find((listed) => listed.sessionId === sessionId) : undefined
  const kept = remembered ?? (row && row.kind === 'channel')
  const answer = sure ?? kept

  useEffect(() => {
    if (sessionId && answer !== undefined && !failures.has(sessionId)) keepKind(sessionId, answer)
  }, [sessionId, answer])

  useEffect(() => {
    // A kept channel shows at once and is still asked about: only this says it is gone.
    if (!teamId || !sessionId || sure !== undefined || kept === false) return
    let live = true
    let retry: number | undefined

    api
      .agentGetConversation(sessionId, teamId, { tail: 1, messages: 'omit', runtimeState: 'omit' })
      .then(
        (detail) => {
          failures.delete(sessionId)
          known.set(sessionId, detail.kind === 'channel')
          if (live) setAttempt((n) => n + 1)
        },
        (err: unknown) => {
          const refused = isConversationUnavailable(err)

          if (kept && !refused) {
            if (live) retry = window.setTimeout(() => setAttempt((n) => n + 1), ASK_AGAIN_MS)

            return
          }
          if (refused) forgetKind(sessionId)
          const { tries, givenUp, delayMs } = afterFailedCheck(err, failures.get(sessionId) ?? 0)

          failures.set(sessionId, tries)
          if (givenUp) known.set(sessionId, false)
          if (live) retry = window.setTimeout(() => setAttempt((n) => n + 1), delayMs)
        },
      )

    return () => {
      live = false
      window.clearTimeout(retry)
    }
  }, [teamId, sessionId, sure, kept, attempt])

  return answer
}
