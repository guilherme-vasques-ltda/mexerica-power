// Reads the person's own dated things for the calendar: their reminders still to come and their
// personal tasks. A server without them, or any failure, answers "not available" and the layer hides.
import { askHome, HomeError } from '../home/client.ts'
import { request, taskScope } from '../personal-tasks/client.ts'

import { parseReminders } from './calendarPersonal.ts'

import type { Item } from '../personal-tasks/contract.ts'
import type { ReminderRow } from './calendarPersonal.ts'

export async function readReminders(teamId: string): Promise<ReminderRow[] | null> {
  try {
    return parseReminders(await askHome(teamId, { kind: 'reminders' }))
  } catch (error) {
    if (error instanceof HomeError) return null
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

export async function readPersonalTasks(teamId: string, userId: string): Promise<Item[] | null> {
  const reply = await request(taskScope(teamId, userId), { kind: 'snapshot' })
  const items = reply.ok ? (reply.value as { items?: unknown } | null)?.items : undefined

  return Array.isArray(items) ? items.filter(isItem) : null
}
