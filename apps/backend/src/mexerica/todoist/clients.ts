// This server's registration at Todoist, made on the first sign-in and reused. Todoist limits how
// often one caller may register, so sign-ins that start together share one registration.
import { AppError } from '@/lib/errors'

import { openCalendar, sealCalendar } from '../google-calendar/seal'

import { registerClient } from './oauth'
import { clientContext, todoistClients } from './store'

import type { TodoistFetch } from './http'
import type { TodoistClient } from './oauth'
import type { TodoistClientRow, TodoistPurpose } from './store'

const opened = (row: TodoistClientRow | null): TodoistClient | null => {
  if (!row) return null
  try {
    return JSON.parse(openCalendar(row.client, clientContext(row._id))) as TodoistClient
  } catch {
    return null
  }
}

async function findClient(id: string, purpose: TodoistPurpose, uri: string, fetch?: TodoistFetch) {
  const row = await todoistClients().findOne({ _id: id })
  const known = opened(row)

  if (known) return known
  // Sealed with a key this server no longer has: registered again.
  if (row) await todoistClients().deleteOne({ _id: id, createdAt: row.createdAt })
  const client = await registerClient(purpose, uri, fetch).catch(() => {
    throw new AppError(503, 'todoist_busy', 'Todoist asked to wait; try again shortly')
  })

  try {
    await todoistClients().insertOne({
      _id: id,
      client: sealCalendar(JSON.stringify(client), clientContext(id)),
      createdAt: new Date(),
    })

    return client
  } catch {
    return opened(await todoistClients().findOne({ _id: id })) ?? client
  }
}

const finding = new Map<string, Promise<TodoistClient>>()

export function clientFor(
  purpose: TodoistPurpose,
  redirectUri: string,
  fetchImpl?: TodoistFetch,
): Promise<TodoistClient> {
  const id = `${purpose}:${redirectUri}`
  const search =
    finding.get(id) ??
    findClient(id, purpose, redirectUri, fetchImpl).finally(() => finding.delete(id))

  finding.set(id, search)

  return search
}

/** Todoist no longer accepts this registration: the next sign-in makes a new one. */
export const forgetClient = (purpose: TodoistPurpose, redirectUri: string) =>
  todoistClients().deleteOne({ _id: `${purpose}:${redirectUri}` })
