import { readPlan } from './plan.ts'

import type { Message } from '../../components/agent/panel/model.ts'
import type { Part, ToolPart } from '../../components/agent/panel/parts.ts'
import type { PlanSnapshot } from './plan.ts'

/** The runtimes' own list tools, by name with case and punctuation set aside. */
const LIST_TOOLS = ['todowrite', 'updatetodos', 'todolist', 'updateplan', 'writetodos']
const SETTLED = new Set([
  'input-available',
  'approval-requested',
  'approval-responded',
  'output-available',
])

function isListCall(part: Part): part is ToolPart {
  if (part.type !== 'tool' || !SETTLED.has(part.state)) return false
  if (part.subagent || part.parentToolUseId || part.toolName.startsWith('mcp__')) return false
  const name = part.toolName.toLowerCase().replace(/[^a-z0-9]/g, '')

  return LIST_TOOLS.includes(name)
}

/** The checklist the message's last well-formed list call carries: empty when it cleared the list, null when the message has no list call. */
export function messagePlan(message: Message): PlanSnapshot | null {
  for (let i = message.parts.length - 1; i >= 0; i--) {
    const part = message.parts[i]

    if (!isListCall(part)) continue
    const plan = readPlan(part.input, part.toolCallId.startsWith('acp-plan-'))

    if (plan) return plan
  }

  return null
}

/** The assistant messages around `index`, up to the person's messages on either side. */
function turnBounds(messages: readonly Message[], index: number): [number, number] {
  let from = index
  let to = index

  while (
    from > 0 &&
    messages[from].turnOrigin !== 'autonomous' &&
    messages[from - 1].role === 'assistant'
  )
    from--
  while (
    to < messages.length - 1 &&
    messages[to + 1].role === 'assistant' &&
    messages[to + 1].turnOrigin !== 'autonomous'
  )
    to++

  return [from, to]
}

function turnPlan(messages: readonly Message[], from: number, to: number): PlanSnapshot | null {
  for (let i = to; i >= from; i--) {
    const plan = messagePlan(messages[i])

    if (plan) return plan.items.length > 0 || plan.partial ? plan : null
  }

  return null
}

/** The checklist of the turn running now: none until the bot answers the latest message. */
export function liveTurnPlan(messages: readonly Message[]): PlanSnapshot | null {
  const last = messages.length - 1

  if (last < 0 || messages[last].role !== 'assistant') return null
  const [from, to] = turnBounds(messages, last)

  return turnPlan(messages, from, to)
}

function lastTurnIndex(messages: readonly Message[], messageId: string): number {
  const index = messages.findIndex((message) => message.id === messageId)
  const following = messages[index + 1]

  return index >= 0 &&
    messages[index].role === 'assistant' &&
    !(following?.role === 'assistant' && following.turnOrigin !== 'autonomous')
    ? index
    : -1
}

/** Cards about the whole turn belong to its last assistant message. */
export function turnMessagesEndingAt(
  messages: readonly Message[],
  messageId: string,
): readonly Message[] {
  const index = lastTurnIndex(messages, messageId)

  return index < 0 ? [] : messages.slice(turnBounds(messages, index)[0], index + 1)
}

/** The checklist of a finished turn, only for the turn's last message so it shows once. */
export function endedTurnPlan(
  messages: readonly Message[],
  messageId: string,
): PlanSnapshot | null {
  const index = lastTurnIndex(messages, messageId)

  if (index < 0) return null
  const [from] = turnBounds(messages, index)

  return turnPlan(messages, from, index)
}
