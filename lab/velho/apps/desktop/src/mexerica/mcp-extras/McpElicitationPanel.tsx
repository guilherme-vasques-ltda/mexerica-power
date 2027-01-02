import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'

import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryKeys } from '../../lib/query/keys'

import { mcpExtrasCopy } from './copy'
import { subscribeMcpElicitationEvents } from './elicitationEvents'
import { McpElicitationCard } from './McpElicitationCard'

import type { ElicitationCardView } from '../../../shared/mexerica/mcp-extras'

const ACTIVE_POLL_MS = 1_500

export function McpElicitationPanel({
  teamId,
  sessionId,
  streaming = false,
}: {
  teamId: string
  sessionId: string
  streaming?: boolean
}) {
  const userId = useCurrentUser()?.id
  const queryClient = useQueryClient()
  const key = queryKeys.mcpElicitations(teamId, sessionId)
  const copy = mcpExtrasCopy()

  useEffect(() => {
    return subscribeMcpElicitationEvents((event) => {
      if (event.sessionId && event.sessionId !== sessionId) return
      if (event.teamId && event.teamId !== teamId) return
      void queryClient.invalidateQueries({ queryKey: key })
    })
  }, [key, queryClient, sessionId, teamId])

  const { data } = useQuery<ElicitationCardView[] | null>({
    queryKey: key,
    queryFn: () => window.api.mexericaListMcpElicitations(sessionId, teamId),
    enabled: Boolean(userId && teamId && sessionId),
    refetchInterval: streaming ? ACTIVE_POLL_MS : false,
    refetchIntervalInBackground: false,
    retry: false,
    gcTime: 0,
  })

  const respond = useMutation({
    mutationFn: async (opts: {
      card: ElicitationCardView
      action: 'accept' | 'decline'
      content?: Record<string, unknown>
      openUrl?: string
    }) => {
      if (opts.openUrl) {
        await window.api.mexericaOpenElicitationUrl(opts.openUrl)
      }

      return await window.api.mexericaRespondMcpElicitation(sessionId, teamId, opts.card.id, {
        action: opts.action,
        revision: opts.card.revision,
        ...(opts.content ? { content: opts.content } : {}),
      })
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: key })
    },
    onError: (err) => {
      toast.apiError(copy.elicitationTitle, err)
      void queryClient.invalidateQueries({ queryKey: key })
    },
  })

  const list = data ?? []
  const card = list[0]

  if (!card) return null

  return (
    <McpElicitationCard
      key={`${card.id}:${String(card.revision)}`}
      card={card}
      more={list.length - 1}
      busy={respond.isPending}
      onSubmitForm={(content) => respond.mutate({ card, action: 'accept', content })}
      onOpenUrlAndAccept={(url) => respond.mutate({ card, action: 'accept', openUrl: url })}
      onDecline={() => respond.mutate({ card, action: 'decline' })}
    />
  )
}
