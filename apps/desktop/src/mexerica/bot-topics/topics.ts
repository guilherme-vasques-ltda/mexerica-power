// Blank conversations with a Bot (MEP-1539) on the renderer side: the list, the + and the
// detail field that says a conversation is one of them. The server decides who may: a 200 in
// the agreed shape is the only sign it offers them; anything else hides the strip.
import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'

import { parseBotTopics, parseCreatedBotTopic } from '../../../shared/mexerica/bot-topics'
import { api } from '../../api'
import { botOfChannel, readBotChats } from '../../components/channels/botChats'
import { markChannel } from '../../components/channels/channelKind'
import { t } from '../../i18n'
import { onChatTitleChanged } from '../../lib/chatTitleEvents'
import { queryClient } from '../../lib/query/client'
import { answeringInbox } from '../../views/inbox/useInbox'

import { noteTopicOf } from './topicOf'

import type {
  BotTopic,
  BotTopicCapability,
  BotTopics,
  NewBotTopic,
} from '../../../shared/mexerica/bot-topics'
import type { AgentConversation } from '../../api'
import type { DecisionAnswer } from '../../api/agent-chat-types'

export type { BotTopic, BotTopicCapability }

const NO_CAPABILITIES: BotTopicCapability[] = []

const TOPICS_MS = 60_000

export const botTopicsKey = (teamId: string, bot: string) =>
  ['team', teamId, 'mexerica-bot-topics', bot] as const

class UnexpectedAnswer extends Error {}

export async function readBotTopics(teamId: string, bot: string): Promise<BotTopics> {
  const parsed = parseBotTopics(await window.api.mexericaListBotTopics(teamId, bot))

  if (!parsed) throw new UnexpectedAnswer('bot topics: unexpected answer')
  // A topic is never a channel: say so before it opens, so no other view flashes first.
  for (const topic of parsed.topics) markChannel(topic.sessionId, false)

  return parsed
}

function withTopics(
  listed: BotTopics | undefined,
  change: (topics: BotTopic[]) => BotTopic[],
): BotTopics | undefined {
  return listed && { ...listed, topics: change(listed.topics) }
}

/**
 * Whether the Bot may have topics as far as its listed row tells: only an own, private, ordinary
 * Bot. The server checks again; an unknown row leaves the call to it.
 */
export function mayHaveTopics(
  row: (Partial<AgentConversation> & { generalAccess?: string }) | undefined,
): boolean {
  if (!row) return true

  return (
    row.isOwner !== false &&
    !row.archivedAt &&
    !row.berga &&
    !row.external &&
    !row.externalBotDirect &&
    !row.externalBotPrivateRoom &&
    (row.generalAccess === undefined || row.generalAccess === 'none')
  )
}

/**
 * The Bot's topics, and whether the server offers them at all (hidden while unknown).
 * `pollMs` reads them again on that beat, for what they wait on.
 */
export function useBotTopics(teamId: string, bot: string | undefined, pollMs?: number) {
  const query = useQuery(
    {
      queryKey: botTopicsKey(teamId, bot ?? ''),
      queryFn: () => readBotTopics(teamId, bot ?? ''),
      enabled: Boolean(bot),
      staleTime: TOPICS_MS,
      refetchInterval: pollMs,
      retry: false,
    },
    queryClient,
  )

  useEffect(() => {
    if (!bot) return

    return onChatTitleChanged((change) => {
      if (change.teamId !== teamId) return
      queryClient.setQueryData<BotTopics>(botTopicsKey(teamId, bot), (listed) =>
        withTopics(listed, (topics) =>
          topics.map((topic) =>
            topic.sessionId === change.sessionId ? { ...topic, title: change.title } : topic,
          ),
        ),
      )
    })
  }, [teamId, bot])

  const listed = bot && !query.isError ? query.data : undefined

  return {
    supported: listed !== undefined,
    topics: listed?.topics ?? [],
    capabilities: listed?.capabilities ?? NO_CAPABILITIES,
    nativeRuntimeId: listed?.nativeRuntimeId,
  }
}

/**
 * Opens a new, empty topic of the Bot passed to `mutate`, from the chat `from`. The server copies nothing into it;
 * only a chosen model and the topic's own rule go with it, where the server offers them.
 * `onOpened` decides whether to go there: the answer may come after the person moved on.
 */
export function useCreateBotTopic(
  teamId: string,
  onOpened: (made: { bot: string; from: string; sessionId: string }) => void,
) {
  return useMutation(
    {
      mutationFn: async ({
        bot,
        options,
      }: {
        bot: string
        from: string
        options?: NewBotTopic
      }) => {
        const made = parseCreatedBotTopic(
          await window.api.mexericaCreateBotTopic(teamId, bot, options),
        )

        if (!made) throw new UnexpectedAnswer('bot topic: unexpected answer')

        return made
      },
      onSuccess: (made, { bot, from }) => {
        markChannel(made.sessionId, false)
        noteTopicOf(made.sessionId, bot)
        queryClient.setQueryData<BotTopics>(botTopicsKey(teamId, bot), (listed) =>
          withTopics(listed, (topics) =>
            topics.some((topic) => topic.sessionId === made.sessionId) ? topics : [...topics, made],
          ),
        )
        void queryClient.invalidateQueries({ queryKey: botTopicsKey(teamId, bot) })
        onOpened({ bot, from, sessionId: made.sessionId })
      },
    },
    queryClient,
  )
}

/** The name a topic shows: its own title, else "Topic 2" by its place among the Bot's topics. */
export function topicTitle(topic: BotTopic, index: number): string {
  return topic.title.trim() || t('Topic {n}', { n: index + 1 })
}

/** The Bot's own open chat, only found, never made: a topic never creates another channel. */
export async function findBotMainChat(
  teamId: string,
  bot: string,
  listed: readonly AgentConversation[] | undefined,
): Promise<string | undefined> {
  const known = listed?.find(
    (chat) => chat.kind === 'channel' && !chat.archivedAt && botOfChannel(chat) === bot,
  )

  if (known) return known.sessionId
  const chats = await readBotChats(
    (cursor) =>
      api.agentListConversations(teamId, {
        scope: 'mine',
        kind: 'channel',
        limit: 100,
        sort: 'activity',
        ...(cursor ? { cursor } : {}),
      }),
    bot,
  )

  return chats.find((chat) => !chat.archivedAt)?.sessionId
}

/** The name of the topic on screen, as the strip shows it; undefined for any other chat. */
export function useBotTopicName(
  teamId: string,
  bot: string | undefined,
  sessionId: string | null,
): string | undefined {
  const { topics } = useBotTopics(teamId, bot)
  const index = topics.findIndex((topic) => topic.sessionId === sessionId)

  return index < 0 ? undefined : topicTitle(topics[index], index)
}

/**
 * Where a topic decision answered here is held hidden: its topic and id together, since two topics
 * may ask with the same id, and apart from the ids of every other question on this device.
 */
export const topicAnswerKey = (topicSessionId: string, requestId: string) =>
  `mexerica-topic:${topicSessionId}:${requestId}`

/**
 * Hidden at once, and back with the server's words if refused. A listing that no longer has it
 * drops it for good; one taken but not applied yet keeps it hidden a while, as an Inbox answer.
 */
export function answerTopicDecision(
  teamId: string,
  bot: string,
  topicSessionId: string,
  requestId: string,
  answer: DecisionAnswer,
): Promise<boolean> {
  return answeringInbox(
    topicAnswerKey(topicSessionId, requestId),
    Promise.resolve()
      .then(() =>
        window.api.mexericaAnswerTopicDecision(teamId, topicSessionId, requestId, bot, answer),
      )
      .then(() => {
        void queryClient.invalidateQueries({ queryKey: botTopicsKey(teamId, bot) })
      }),
  ).then(
    () => true,
    () => false,
  )
}
