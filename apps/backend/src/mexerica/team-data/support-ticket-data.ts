// What reports to the Mexerica team keep, for the registry (MEP-991): the reports a person
// proposed or sent from their chats, and how many they sent in the last day.
import { db } from '@/lib/db'

import { forgetGestaoTarget } from '../gestao/audit'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'
import type { Filter, ObjectId } from 'mongodb'

const collection = (name: string) =>
  db().collection<{ _id: string } & Record<string, unknown>>(name)

/** The operators' access record keeps that a ticket was read or answered, not which one. */
async function eraseTickets(whose: Filter<{ _id: string } & Record<string, unknown>>) {
  const tickets = await collection('mexerica_support_tickets')
    .find<{ _id: ObjectId }>(whose, { projection: { _id: 1 } })
    .toArray()

  for (const { _id } of tickets) await forgetGestaoTarget('ticket', String(_id))

  return collection('mexerica_support_tickets').deleteMany(whose)
}

export const SUPPORT_TICKET_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_support_tickets',
    holds: 'Problems a person reported to the Mexerica team from a chat, and their state',
    exported: false,
    why: 'A report to the team that runs this server, not the team’s own work',
    expiresWithin: 'A day for an unsent report; configured inactivity period for support chats',
    eraseTeam: (teamId) => eraseTickets({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => eraseTickets({ userId }),
  },
  {
    collection: 'mexerica_support_ticket_messages',
    holds: 'What a person and the Mexerica team wrote to each other about a ticket',
    exported: false,
    why: 'A conversation with the team that runs this server, not the team’s own work',
    expiresWithin: 'Configured inactivity period after the last message',
    eraseTeam: (teamId) =>
      collection('mexerica_support_ticket_messages').deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => collection('mexerica_support_ticket_messages').deleteMany({ userId }),
  },
  {
    collection: 'mexerica_support_ticket_images',
    holds: 'Screenshots a person marked and sent with a report',
    exported: false,
    why: 'A report to the team that runs this server, not the team’s own work',
    expiresWithin: 'Kept with its report',
    eraseTeam: (teamId) =>
      collection('mexerica_support_ticket_images').deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => collection('mexerica_support_ticket_images').deleteMany({ userId }),
  },
  {
    collection: 'mexerica_support_ticket_quota',
    holds: 'When each person sent their reports and support messages in the last day',
    exported: false,
    why: 'Internal guard',
    expiresWithin: 'A day',
    eraseAccount: (userId) =>
      collection('mexerica_support_ticket_quota').deleteMany({ _id: userId }),
  },
]
