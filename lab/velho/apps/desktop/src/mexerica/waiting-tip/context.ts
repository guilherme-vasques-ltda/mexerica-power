// What each conversation has to teach, and which answer it is waiting for.
import { parseMessageMetadata } from '../../components/agent/panel/messageMetadata'
import { runtimeTurnActive } from '../../lib/runtimeExecution'

import type { AgentPersistedMessage } from '../../api'
import type { Tab } from '../../components/agent/panel/model'
import type { TipId } from './tips'

const EVERYWHERE: readonly TipId[] = ['shortcuts', 'palette', 'snooze']

/** A Bot chat: the answer awaited is to the last post a person wrote. */
export function chatTipContext(
  channelId: string,
  messages: readonly AgentPersistedMessage[],
  canReply: boolean,
): { turnKey: string; available: TipId[] } {
  const asked = messages.findLast(
    (message) => parseMessageMetadata(message.metadata)?.sender.type === 'user',
  )

  return {
    turnKey: `${channelId}:${asked?.id ?? ''}`,
    available: [
      ...EVERYWHERE,
      ...(canReply && messages.length > 0 ? (['reply', 'quote'] as const) : []),
    ],
  }
}

/**
 * A Task is waiting while its status line runs a turn that asks nothing of the person.
 * `requestPending` is the prompt in flight, not a question: only `requests` asks.
 */
export function taskIsWaiting(
  tab: Tab,
  statusLabel: string | null,
  sendingFeedback: boolean,
): boolean {
  const runtime = tab.runtimeState

  if (statusLabel === null || tab.error || tab.agentSetupRequired) return false
  if (runtime?.requests?.length) return false

  return sendingFeedback || (runtimeTurnActive(runtime) && tab.phase !== 'stopping')
}

export function taskTipContext(
  tab: Tab,
  changedFiles: boolean,
): { turnKey: string; available: TipId[] } {
  const asked = tab.messages.findLastIndex((message) => message.role === 'user')
  const replied = tab.messages.slice(0, asked).some((message) => message.role === 'assistant')
  const writes = !tab.readOnly

  return {
    turnKey: `${tab.sessionId}:${tab.messages[asked]?.id ?? ''}`,
    available: [
      ...EVERYWHERE,
      'activity',
      'copy',
      ...(writes && replied ? (['quote'] as const) : []),
      ...(writes && replied && tab.canRewind ? (['rewind'] as const) : []),
      ...(writes && changedFiles ? (['undo'] as const) : []),
    ],
  }
}
