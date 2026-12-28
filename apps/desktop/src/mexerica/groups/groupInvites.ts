// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { api } from '../../api'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient, NOW } from '../../lib/query/client'
import { participantsQuery } from '../../lib/query/team'
import { bridgeCall, decodeLinks } from '../bot-bridge/useExternalBots'

import type { Pickable } from '../../components/agent/PersonFace'

/** Always read the actual group, including when a write might have succeeded without a reply. */
export async function missingInvites(team: string, chat: string, picked: Pickable[]) {
  const [people, bots, external] = await Promise.all([
    picked.some((item) => !item.agent)
      ? queryClient.fetchQuery({ ...participantsQuery(team, chat), ...NOW, retry: false })
      : undefined,
    picked.some((item) => item.agent && !item.externalLinkId)
      ? api.agentListChannelAgents(chat, team)
      : undefined,
    picked.some((item) => item.externalLinkId)
      ? bridgeCall(team, { kind: 'list' }).then(decodeLinks)
      : [],
  ])
  const present = new Set([
    ...(people?.participants.map((p) => p.id) ?? []),
    ...(bots?.agents.map((bot) => bot.sessionId) ?? []),
  ])

  return picked.filter((item) =>
    item.externalLinkId
      ? !external.some(
          (link) =>
            link.id === item.externalLinkId && link.conversations.some((c) => c.channel === chat),
        )
      : !present.has(item.id),
  )
}

export async function inviteGroup(team: string, chat: string, picked: Pickable[]) {
  const people = picked.filter((member) => !member.agent).map((member) => member.id)
  const settled = await Promise.allSettled([
    ...(people.length ? [api.agentInviteConversationParticipants(chat, team, people, false)] : []),
    ...picked
      .filter((member) => member.agent)
      .map((agent) =>
        agent.externalLinkId
          ? bridgeCall(team, {
              kind: 'attach',
              id: agent.externalLinkId,
              channel: chat,
              mode: 'room',
            })
          : api.agentAddChannelAgent(chat, team, agent.id, agent.guest),
      ),
  ])
  const failure = settled.find((r) => r.status === 'rejected')

  if (failure) toast.apiError(t('Failed to add teammates'), failure.reason)
}
