// When an AI has given no sign of life for a while, and which message it left waiting (MEP-1796).
import { answeredAfter, retractTarget } from '../../components/agent/panel/composerRecall.ts'
import { waitingMessages } from '../../components/agent/panel/queuedAutoSend.ts'
import { runtimeAllows } from '../../lib/runtimeExecution.ts'

import type { Message, Tab } from '../../components/agent/panel/model.ts'
import type { RuntimeExecution } from '../../lib/runtimeExecution.ts'

export const SLOW_START_MS = 30_000

/**
 * The runtime's phases before the AI sends anything. Thought, text, plan, tool, retry,
 * approval and a session still being prepared each have a phase of their own.
 */
const SILENT_PHASES = new Set(['starting', 'working'])

/** The phases only an AI that has already done something reaches. */
const ALIVE_PHASES = new Set([
  'thinking',
  'responding',
  'plan',
  'running_tools',
  'retrying',
  'waiting_for_input',
  'provider_wait',
])

/** The chat waits that showed a sign: a post carries no record of what the Bot did for it. */
const alive = new Set<string>()
const KEPT = 200

/**
 * Whether no Bot answering a chat has shown anything since a person's post. `answering` holds
 * every Bot whose turn is for this chat; `lastFromPerson` is false once a Bot has posted.
 */
export function silentChat(
  turnKey: string,
  lastFromPerson: boolean,
  answering: readonly RuntimeExecution[],
): boolean {
  if (!alive.has(turnKey) && answering.some((state) => ALIVE_PHASES.has(state.phase ?? ''))) {
    if (alive.size >= KEPT) alive.delete(alive.values().next().value!)
    alive.add(turnKey)
  }

  return (
    lastFromPerson &&
    answering.length > 0 &&
    !alive.has(turnKey) &&
    answering.every((state) => SILENT_PHASES.has(state.phase ?? ''))
  )
}

/** The message whose AI has shown no sign of life, when no other notice explains the wait. */
export function silentMessage(tab: Tab): Message | null {
  if (!SILENT_PHASES.has(tab.runtimeState?.phase ?? '')) return null
  // An automation's run waits on nobody.
  if (tab.activitySource?.origin === 'trigger') return null
  if (tab.queueHeld || waitingMessages(tab).length > 0) return null
  const index = tab.messages.findLastIndex((message) => message.role === 'user')

  return index < 0 || answeredAfter(tab.messages, index) ? null : (tab.messages[index] ?? null)
}

/**
 * Whether stopping the turn gives the whole message back: this person's own running send,
 * with nothing (a quoted reply, a model asked for subtasks) the composer cannot take back.
 */
export function canTakeBack(tab: Tab, message: Message): boolean {
  if (tab.readOnly || !runtimeAllows(tab.runtimeState, 'cancel')) return false
  if (message.metadata?.replyTo || message.metadata?.modelHint) return false
  const target = retractTarget(tab)

  return target?.kind === 'turn' && target.draft.id === message.id
}
