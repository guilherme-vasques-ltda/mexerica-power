import { useInfiniteQuery } from '@tanstack/react-query'
import { useContext, useMemo } from 'react'

import { agentSessionUrl } from '../../components/agent/sessionUrl'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { useAgentRuntimeStates } from '../../lib/agentRuntimeStates'
import { queryClient } from '../../lib/query/client'
import { useInboxQuestions } from '../../views/inbox/useInboxQuestions'
import { openControlTower } from '../berga/navigation'
import { towerQuery, useBergaEnabled } from '../berga/queries'
import { BergaScreenContext } from '../berga/screen/context'
import { RequestLine } from '../berga/screen/RequestLine'
import { mergePages, withRequestAttention } from '../berga/tower-model'
import { useRequestStops } from '../berga/useRequestStops'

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
  const newScreen = useContext(BergaScreenContext)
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

  const live = Boolean(page?.requests.some((one) => one.id === request.id))
  const stops = useRequestStops(live ? request : undefined, teamId, () => tower.refetch())

  const named = { ...request, title: requestName(request, asked) }

  if (newScreen)
    return (
      <RequestLine
        request={named}
        live={live}
        teamId={teamId}
        names={new Map(page?.bots.map((bot) => [bot.botId, bot.name]))}
        refresh={() => tower.refetch()}
        onOpenConversation={
          onOpen &&
          ((sessionId) => {
            onOpen(agentSessionUrl(teamId, sessionId), false)
          })
        }
      />
    )

  return (
    <DelegationCard
      request={named}
      botName={(botId) => page?.bots.find((bot) => bot.botId === botId)?.name}
      onOpenWork={
        onOpen &&
        ((sessionId) => {
          onOpen(agentSessionUrl(teamId, sessionId), false)
        })
      }
      stops={live ? stops : undefined}
      onOpenTower={enabled ? () => openControlTower(teamId) : undefined}
    />
  )
}
