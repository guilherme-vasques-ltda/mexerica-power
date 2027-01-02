import { turnGithubRefs } from '../../../components/agent/panel/githubRefs'
import { turnLocalUrls } from '../../../components/agent/panel/localUrls'
import { unreadFrom, useUnreadMarks } from '../../../lib/agentUnreadSessions'
import { endedTurnPlan } from '../../bot-plan/read'
import { turnsOfReply } from '../../chat/checkpoints/turnMatch'
import { turnsVersion, useTurns } from '../../chat/checkpoints/useCheckpoints'
import { useRewindTarget } from '../../chat/rewind/context'

import type { Message, Tab } from '../../../components/agent/panel/model'

/**
 * The messages the chat draws something around, outside their parts: a folded line would lose it,
 * so their turn never folds (MEP-2768). A new thing drawn around a message belongs here.
 */
export function useDrawnAround(
  tab: Tab,
  messages: readonly Message[],
  {
    downloads,
    stepResultId,
    videoIds,
    browserReplies,
  }: {
    downloads: ReadonlyMap<string, readonly unknown[]>
    stepResultId?: string
    videoIds?: ReadonlySet<string>
    browserReplies: ReadonlyMap<string, unknown>
  },
): Set<string> {
  // The Changes card and its Undo, kept by this computer.
  const rounds = useTurns(tab.readOnly ? undefined : tab.sessionId, turnsVersion(tab))
  const rewinds = useRewindTarget()?.rewinds
  const unreadAt = useUnreadMarks(() => unreadFrom(tab.sessionId))

  if (!messages.some((message) => message.metadata?.bergaWake)) return new Set()

  return new Set(
    messages
      .filter(
        (message) =>
          Boolean(downloads.get(message.id)?.length) ||
          message.id === stepResultId ||
          message.id === unreadAt ||
          videoIds?.has(message.id) ||
          browserReplies.has(message.id) ||
          rewinds?.some((rewind) => rewind.messageId === message.id) ||
          Boolean(message.reactions?.length) ||
          message.turnOrigin === 'autonomous' ||
          turnsOfReply(tab.messages, message.id, rounds).length > 0 ||
          Boolean(endedTurnPlan(messages, message.id)) ||
          turnGithubRefs(message.parts).length > 0 ||
          turnLocalUrls(message.parts).length > 0,
      )
      .map((message) => message.id),
  )
}
