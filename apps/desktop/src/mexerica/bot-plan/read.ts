import { normalizePlan } from './plan.ts'

import type { Message } from '../../components/agent/panel/model.ts'
import type { Part, ToolPart } from '../../components/agent/panel/parts.ts'
import type { PlanItem } from './plan.ts'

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
export function messagePlan(message: Message): PlanItem[] | null {
  for (let i = message.parts.length - 1; i >= 0; i--) {
    const part = message.parts[i]

    if (!isListCall(part)) continue
    const items = normalizePlan(part.input)

    if (items) return items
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

function turnPlan(messages: readonly Message[], from: number, to: number): PlanItem[] | null {
  for (let i = to; i >= from; i--) {
    const items = messagePlan(messages[i])

    if (items) return items.length > 0 ? items : null
  }

  return null
}

/** The checklist of the turn running now: none until the bot answers the latest message. */
export function liveTurnPlan(messages: readonly Message[]): PlanItem[] | null {
  const last = messages.length - 1

  if (last < 0 || messages[last].role !== 'assistant') return null
  const [from, to] = turnBounds(messages, last)

  return turnPlan(messages, from, to)
}

/** The checklist of a finished turn, only for the turn's last message so it shows once. */
export function endedTurnPlan(messages: readonly Message[], messageId: string): PlanItem[] | null {
  const index = messages.findIndex((message) => message.id === messageId)

  if (index < 0 || messages[index].role !== 'assistant') return null
  const following = messages[index + 1]

  if (following?.role === 'assistant' && following.turnOrigin !== 'autonomous') return null
  const [from] = turnBounds(messages, index)

  return turnPlan(messages, from, index)
}
