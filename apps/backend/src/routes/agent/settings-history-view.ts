// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'

import { recordSentence, settingsTimelineLines, withProviders } from './settings-lines'

import type { ConversationOwner } from './conversation-view'
import type { SettingsLookup as Lookup } from './settings-lines'
import type { SettingsChange } from '@/lib/agent/db/settings-history'
import type { AgentConversation } from '@/lib/agent/db/shared'

/** Messages can only separate settings edits in the interval (earlier, later]. */
export async function settingsMessageTimes(
  conversation: Pick<AgentConversation, 'sessionId' | 'userId' | 'settingsHistory'>,
) {
  const history = conversation.settingsHistory ?? []
  const first = history.find(({ via }) => via !== 'placement')
  const edits = history.filter(({ via }) => via !== 'placement' && via !== 'new_chat')
  const initial = edits[0]

  if (!first || !initial || edits.length < 2) return []
  // Preserve the original lower bound even when clocks disagree across servers.
  let earliest = initial.at
  let latest = initial.at

  for (const { at } of edits) {
    if (at < earliest) earliest = at
    if (at > latest) latest = at
  }
  const from = first.at > earliest ? first.at : earliest

  if (from >= latest) return []
  // One match settles a single gap. Longer histories may have several distinct gaps.
  const docs = await agentMessages()
    .find(
      {
        sessionId: conversation.sessionId,
        userId: conversation.userId,
        createdAt: { $gt: from, $lte: latest },
      },
      { projection: { _id: 0, createdAt: 1 }, limit: edits.length === 2 ? 1 : 0 },
    )
    .toArray()

  return docs.map((doc) => doc.createdAt)
}

/** The agents that made changes, by session id, with their current names and runtimes. */
export async function settingsAgents(changes: readonly SettingsChange[] = []) {
  const ids = [...new Set(changes.flatMap((change) => change.agentSessionId ?? []))]
  const docs = ids.length
    ? await agentConversations()
        .find(
          { sessionId: { $in: ids } },
          { projection: { sessionId: 1, title: 1, agentRuntime: 1, runtimeId: 1 } },
        )
        .toArray()
    : []

  return new Map(
    docs.map((doc) => [
      doc.sessionId,
      {
        sessionId: doc.sessionId,
        title: doc.title,
        ...(doc.agentRuntime ? { provider: doc.agentRuntime } : {}),
        ...(doc.runtimeId ? { runtimeId: doc.runtimeId } : {}),
      },
    ]),
  )
}

export const settingsUserIds = (changes: readonly SettingsChange[] = []) =>
  changes.flatMap((change) => (change.actorId === 'system' ? [] : [change.actorId]))

function actorOf(change: SettingsChange, { owners, agents }: Lookup) {
  if (change.actorId === 'system') return { type: 'system' as const }
  const owner = owners.get(change.actorId)
  const agent = change.agentSessionId ? agents.get(change.agentSessionId) : undefined

  return {
    type: change.agentSessionId ? ('agent' as const) : ('user' as const),
    userId: change.actorId,
    name: owner?.name ?? 'Someone',
    ...(change.agentSessionId
      ? { agentSessionId: change.agentSessionId, ...(agent ? { agentTitle: agent.title } : {}) }
      : {}),
  }
}

/** The API's records, oldest first: every settings change, and moves recorded before them. */
export function serializeSettingsHistory(
  conversation: Pick<AgentConversation, 'settingsHistory' | 'timelineEvents'>,
  lookup: Lookup,
) {
  const legacy = (conversation.timelineEvents ?? []).flatMap((event) =>
    event.kind === 'runtime_moved'
      ? [
          {
            at: event.at.toISOString(),
            actor: event.reason
              ? { type: 'system' as const }
              : {
                  type: 'user' as const,
                  userId: event.actorId,
                  name: lookup.owners.get(event.actorId)?.name ?? 'Someone',
                },
            via: event.reason ? ('runtime_fallback' as const) : ('runtime_move' as const),
            ...(event.reason ? { reason: event.reason } : {}),
            runtime: {
              ...(event.fromLabel
                ? {
                    from: {
                      label: event.fromLabel,
                      provider: event.fromProvider,
                      ...(event.fromId ? { runtimeId: event.fromId } : {}),
                    },
                  }
                : {}),
              to: {
                label: event.toLabel,
                provider: event.toProvider,
                ...(event.toId ? { runtimeId: event.toId } : {}),
              },
            },
          },
        ]
      : [],
  )
  const recorded = withProviders(conversation.settingsHistory ?? []).map(({ change, provider }) => {
    const { at, actorId: _actorId, agentSessionId: _agent, ...rest } = change
    const text = recordSentence(change, provider, lookup)

    return {
      ...rest,
      at: at.toISOString(),
      actor: actorOf(change, lookup),
      ...(text ? { text } : {}),
    }
  })

  return [...legacy, ...recorded].sort((a, b) => a.at.localeCompare(b.at))
}

/** A conversation's settings lines, placed among its messages. */
export async function conversationSettingsLines(
  conversation: Pick<AgentConversation, 'sessionId' | 'userId' | 'settingsHistory'>,
  owners: Map<string, ConversationOwner>,
) {
  return settingsTimelineLines(
    conversation.settingsHistory,
    { owners, agents: await settingsAgents(conversation.settingsHistory) },
    await settingsMessageTimes(conversation),
  )
}
