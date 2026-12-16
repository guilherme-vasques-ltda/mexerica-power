import { localDay, localTime, validTimeZone } from '@/mexerica/berga/brief-policy'

import type {
  ChatMessage,
  PendingStateInput,
  PendingTodoEntry,
  RecalledMemoryEntry,
  VolatileStateInput,
} from './types'
import type { PersonalRecallItem } from '@/lib/agent/memory-slots/types'
import type { UIMessage } from 'ai'

export type TodoLike = {
  readonly _id?: { toHexString(): string } | string
  readonly id?: string
  readonly title: string
  readonly createdAt: Date
}

const ALLOWED_UI_ROLES = new Set<string>(['user', 'assistant', 'system'])

function formatAgeLabel(at: Date, now: Date): string {
  const hours = Math.floor((now.getTime() - at.getTime()) / 3_600_000)

  return `${hours < 1 ? '<1' : String(hours)}h`
}

function resolveTodoId(item: TodoLike): string {
  if (typeof item.id === 'string' && item.id.length > 0) return item.id
  if (typeof item._id === 'string' && item._id.length > 0) return item._id
  if (item._id && typeof item._id === 'object') return item._id.toHexString()

  return 'item'
}

/** Converts active inbox/to-do records into a structured PendingStateInput. */
export function toPendingState(input: {
  readonly inboxCount?: number
  readonly inboxOldest?: Date
  readonly todosTotal?: number
  readonly todos?: readonly TodoLike[]
  readonly now?: Date
}): PendingStateInput | undefined {
  const now = input.now ?? new Date()
  const todos: PendingTodoEntry[] = (input.todos ?? []).map((item) => ({
    id: resolveTodoId(item),
    title: item.title,
    ageLabel: formatAgeLabel(item.createdAt, now),
  }))
  const inboxCount = input.inboxCount ?? 0
  const todosTotal = input.todosTotal ?? todos.length

  if (inboxCount <= 0 && todosTotal <= 0 && todos.length === 0) return undefined

  return {
    ...(inboxCount > 0 ? { inboxCount } : {}),
    ...(inboxCount > 0 && input.inboxOldest
      ? { inboxOldestLabel: formatAgeLabel(input.inboxOldest, now) }
      : {}),
    ...(todosTotal > 0 ? { todosTotal } : {}),
    ...(todos.length > 0 ? { todos } : {}),
  }
}

/** Extracts validated client timezone, calendar date and local HH:mm clock. */
export function toClientTimeState(
  timeZone: string | null | undefined,
  now = new Date(),
): Pick<VolatileStateInput, 'timeZone' | 'clientDate' | 'clientTime'> {
  const zone = typeof timeZone === 'string' ? timeZone.trim() : ''

  if (!zone || !validTimeZone(zone)) return {}

  return {
    timeZone: zone,
    clientDate: localDay(now, zone),
    clientTime: localTime(now, zone),
  }
}

/** Maps personal recall items from the memory SPI into cache-prefix entries. */
export function toRecalledMemoryEntries(
  items: readonly PersonalRecallItem[],
): RecalledMemoryEntry[] {
  return items.map((item) => ({
    id: item.id,
    mode: item.mode,
    text: item.text,
  }))
}

/** Converts persisted AI SDK UIMessages into plain-text ChatMessage history. */
export function uiMessagesToChatMessages(messages: readonly UIMessage[]): ChatMessage[] {
  const out: ChatMessage[] = []

  for (const message of messages) {
    if (!ALLOWED_UI_ROLES.has(message.role)) continue
    const text = message.parts
      .filter((part): part is { type: 'text'; text: string } => part.type === 'text')
      .map((part) => part.text)
      .filter((part) => part.trim().length > 0)
      .join('\n')

    if (!text) continue
    out.push({ role: message.role, content: text })
  }

  return out
}

/** Pure aggregator building a VolatileStateInput from active backend conversation inputs. */
export function buildVolatileStateInput(input: {
  readonly timeZone?: string | null
  readonly now?: Date
  readonly pending?: PendingStateInput
  readonly recalledMemories?: readonly PersonalRecallItem[]
  readonly channels?: readonly string[]
  readonly activeTools?: readonly string[]
  readonly turnNotes?: readonly string[]
}): VolatileStateInput | undefined {
  const clientTime = toClientTimeState(input.timeZone, input.now)
  const recalled = input.recalledMemories ? toRecalledMemoryEntries(input.recalledMemories) : []

  const state: VolatileStateInput = {
    ...clientTime,
    ...(input.pending ? { pending: input.pending } : {}),
    ...(input.channels?.length ? { channels: input.channels } : {}),
    ...(input.activeTools?.length ? { activeTools: input.activeTools } : {}),
    ...(recalled.length > 0 ? { recalledMemories: recalled } : {}),
    ...(input.turnNotes?.length ? { turnNotes: input.turnNotes } : {}),
  }

  return Object.keys(state).length > 0 ? state : undefined
}
