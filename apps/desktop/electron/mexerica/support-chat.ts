// The support chat's calls (MEP-1970), always as the signed-in person.
import {
  isSupportTicketId,
  parseSupportTicket,
  parseSupportTickets,
  supportChatReady,
  supportDraft,
} from '../../shared/mexerica/support-chat.ts'
import { callJson } from '../agent/http.ts'

const ROOT = '/agent/mexerica-support'
const PLATFORM = { darwin: 'macos', win32: 'windows' } as const

const ticketPath = (id: unknown, rest = '') => {
  if (!isSupportTicketId(id)) throw new Error('Invalid conversation')

  return `${ROOT}/tickets/${id}${rest}`
}

/** The support chat's IPC channels, spread into the app's with the report card's (support.ts). */
export const supportChatChannels = {
  // A server without the route has no support chat. Any other failure is one: the app keeps what it
  // knew, so losing the connection never closes a conversation.
  'mexerica:supportChatReady': () =>
    callJson('GET', `${ROOT}/capabilities`).then(supportChatReady, (error: unknown) => {
      if ((error as { status?: unknown } | null)?.status === 404) return false
      throw error
    }),
  'mexerica:supportTickets': async () =>
    parseSupportTickets(await callJson('GET', `${ROOT}/tickets`)),
  'mexerica:supportTicket': async (_e: unknown, id: unknown) =>
    parseSupportTicket(await callJson('GET', ticketPath(id))),
  'mexerica:supportTicketOpen': async (_e: unknown, draft: unknown) =>
    parseSupportTicket(
      await callJson('POST', `${ROOT}/tickets`, {
        ...supportDraft(draft),
        platform: PLATFORM[process.platform as keyof typeof PLATFORM] ?? 'linux',
      }),
    ),
  'mexerica:supportTicketWrite': async (_e: unknown, id: unknown, draft: unknown) =>
    parseSupportTicket(await callJson('POST', ticketPath(id, '/messages'), supportDraft(draft))),
  'mexerica:supportTicketSeen': async (_e: unknown, id: unknown) => {
    await callJson('POST', ticketPath(id, '/seen'), {})
  },
}
