// Reads the person's own dated things for the calendar: their reminders still to come and their
// personal tasks. A server without them, or one that refuses them, answers "not available" and the
// layer hides. A read that got no answer throws, so what is on screen stays until the next one.
import { queryOptions } from '@tanstack/react-query'

import { queryKeys } from '../../lib/query/keys.ts'
import { askHome, HomeError } from '../home/client.ts'
import { capability, request, taskScope } from '../personal-tasks/client.ts'
import { unreachable } from '../personal-tasks/usePersonalTasks.ts'

import { parseReminders } from './calendarPersonal.ts'

import type { Block, Item } from '../personal-tasks/contract.ts'
import type { ReminderRow } from './calendarPersonal.ts'

export const personalItemsKey = (teamId: string, userId: string) =>
  [...queryKeys.team(teamId), 'calendar-personal', userId] as const

export async function readReminders(teamId: string): Promise<ReminderRow[] | null> {
  try {
    return parseReminders(await askHome(teamId, { kind: 'reminders' }))
  } catch (error) {
    if (error instanceof HomeError && !unreachable(error.status)) return null
    throw error
  }
}

const isItem = (value: unknown): value is Item => {
  const item = value as Partial<Item> | null

  return Boolean(
    item &&
    typeof item.id === 'string' &&
    typeof item.title === 'string' &&
    (item.due === null || (typeof item.due === 'object' && typeof item.due.date === 'string')),
  )
}

const isBlock = (value: unknown): value is Block => {
  const block = value as Partial<Block> | null

  return Boolean(
    block &&
    typeof block.id === 'string' &&
    typeof block.taskId === 'string' &&
    typeof block.instant === 'string' &&
    !Number.isNaN(Date.parse(block.instant)) &&
    typeof block.minutes === 'number',
  )
}

/** `reserves`: the server lets the person set time aside for a task. */
export type PersonalTasks = { items: Item[]; blocks: Block[]; reserves: boolean }

async function readPersonalTasks(teamId: string, userId: string): Promise<PersonalTasks | null> {
  const scope = taskScope(teamId, userId)
  const [offer, reply] = await Promise.all([
    request(scope, { kind: 'capability' }),
    request(scope, { kind: 'snapshot' }),
  ])
  const failures = [offer, reply].flatMap((answer) => (answer.ok ? [] : [answer.status]))

  // A refusal of either one still hides the layer when the other got no answer.
  if (failures.length > 0 && failures.every(unreachable))
    throw new Error('Personal tasks unavailable')
  const value = reply.ok ? (reply.value as { items?: unknown; blocks?: unknown } | null) : null

  if (!Array.isArray(value?.items)) return null

  return {
    items: value.items.filter(isItem),
    blocks: Array.isArray(value.blocks) ? value.blocks.filter(isBlock) : [],
    reserves: offer.ok && capability(offer.value)?.features.has('blocks') === true,
  }
}

export const personalTasksQuery = (teamId: string, userId: string) =>
  queryOptions({
    queryKey: [...personalItemsKey(teamId, userId), 'tasks'],
    queryFn: () => readPersonalTasks(teamId, userId),
    retry: false,
  })
