import { useInfiniteQuery } from '@tanstack/react-query'
import { useContext, useMemo } from 'react'

import { agentSessionUrl } from '../../components/agent/sessionUrl'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { useAgentRuntimeStates } from '../../lib/agentRuntimeStates'
import { queryClient } from '../../lib/query/client'
import { useInboxQuestions } from '../../views/inbox/useInboxQuestions'
import { openControlTower } from '../berga/navigation'
import { towerQuery, useBergaEnabled } from '../berga/queries'
import { mergePages, withRequestAttention } from '../berga/tower-model'

import { AskedContext, requestName } from './asked'
import { followedRequest } from './delegation'
import { DelegationCard } from './DelegationCard'

import type { OpenLink } from '../../components/agent/panel/LocalUrlChip'
import type { BergaRequest } from '../berga/contract'

/** The card where Berga handed the work out, kept current by the Control tower's own reading. */
export function DelegationToolPart({
  handed,
  teamId,
  onOpen,
}: {
  handed: BergaRequest
  teamId: string
  onOpen: OpenLink | undefined
}) {
  const asked = useContext(AskedContext)
  const userId = useCurrentUser()?.id ?? ''
  const enabled = useBergaEnabled(teamId)
  const tower = useInfiniteQuery({ ...towerQuery(teamId, userId), enabled }, queryClient)
  const runtimes = useAgentRuntimeStates()
  const questions = useInboxQuestions(teamId)
  const page = useMemo(
    () =>
      withRequestAttention(
        mergePages(tower.data?.pages ?? []),
        runtimes,
        new Set((questions ?? []).map((row) => row.conversation.sessionId)),
      ),
    [tower.data, runtimes, questions],
  )

  const request = followedRequest(handed, page)

  return (
    <DelegationCard
      request={{ ...request, title: requestName(request, asked) }}
      botName={(botId) => page?.bots.find((bot) => bot.botId === botId)?.name}
      onOpenWork={
        onOpen &&
        ((sessionId) => {
          onOpen(agentSessionUrl(teamId, sessionId), false)
        })
      }
      onOpenTower={enabled ? () => openControlTower(teamId) : undefined}
    />
  )
}
