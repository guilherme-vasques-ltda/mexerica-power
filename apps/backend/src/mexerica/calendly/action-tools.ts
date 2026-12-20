// The Bot's Calendly tools that change something (MEP-1288). Calendly e-mails the guests, so the
// Bot says in its answer what it booked, canceled or moved, with whom and when.
import { z } from 'zod'

import { bookMeeting, cancelMeeting, rescheduleMeeting, setNoShow } from './actions'

import type { CalendlyCaller } from './tools'
import type { CalendlyDeps } from './connections'

export const CALENDLY_ACTION_TOOLS = {
  book: 'calendly_book',
  cancel: 'calendly_cancel',
  reschedule: 'calendly_reschedule',
  noShow: 'calendly_no_show',
} as const

const accountId = { type: 'string', description: 'From calendly_accounts.' }
const eventId = { type: 'string', description: 'From calendly_events.' }
const start = {
  type: 'string',
  description: 'An open time from calendly_available_times: ISO 8601 with the offset.',
}
const reason = { type: 'string', description: 'Sent to the guests by Calendly, in their language.' }

export const calendlyActionDefinitions = [
  {
    name: CALENDLY_ACTION_TOOLS.book,
    description:
      'Books a meeting for one guest on an open time of one of the person’s event types (needs Create). Calendly e-mails the guest the invitation. Say in your answer what you booked, with whom and when. When Calendly’s daily booking limit is reached, offer a single-use link instead.',
    inputSchema: {
      type: 'object',
      properties: {
        accountId,
        eventTypeId: { type: 'string', description: 'From calendly_event_types.' },
        start,
        invitee: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            email: { type: 'string' },
            timezone: { type: 'string', description: 'IANA time zone, e.g. America/Sao_Paulo.' },
          },
          required: ['name', 'email', 'timezone'],
          additionalProperties: false,
        },
        location: {
          type: 'object',
          description:
            'Only when the event type offers more than one place: kind as in Calendly, e.g. zoom_conference.',
          properties: { kind: { type: 'string' }, location: { type: 'string' } },
          required: ['kind'],
          additionalProperties: false,
        },
      },
      required: ['accountId', 'eventTypeId', 'start', 'invitee'],
      additionalProperties: false,
    },
  },
  {
    name: CALENDLY_ACTION_TOOLS.cancel,
    description:
      'Cancels one of the person’s meetings for every guest (needs Delete). Calendly e-mails the guests with the reason. There is no undo.',
    inputSchema: {
      type: 'object',
      properties: { accountId, eventId, reason },
      required: ['accountId', 'eventId'],
      additionalProperties: false,
    },
  },
  {
    name: CALENDLY_ACTION_TOOLS.reschedule,
    description:
      'Moves a one-guest meeting to a new open time the person chose (needs Edit): books the new time, then cancels the old one. The guest gets a cancellation and a new invitation; say so. To let the guest pick the time, send their reschedule link from calendly_meeting instead.',
    inputSchema: {
      type: 'object',
      properties: { accountId, eventId, start, reason },
      required: ['accountId', 'eventId', 'start'],
      additionalProperties: false,
    },
  },
  {
    name: CALENDLY_ACTION_TOOLS.noShow,
    description:
      'Marks that one guest did not show up to the person’s meeting, or removes that mark (needs Edit).',
    inputSchema: {
      type: 'object',
      properties: {
        accountId,
        eventId,
        inviteeId: { type: 'string', description: 'From calendly_meeting.' },
        noShow: {
          type: 'boolean',
          description: 'true marks the guest as absent; false removes it.',
        },
      },
      required: ['accountId', 'eventId', 'inviteeId', 'noShow'],
      additionalProperties: false,
    },
  },
] as const

const id = z.string().min(1).max(200)
const when = z.string().min(1).max(64)
const why = z.string().max(500).optional()
const bookArgs = z
  .object({
    accountId: id,
    eventTypeId: id,
    start: when,
    invitee: z
      .object({
        name: z.string().trim().min(1).max(200),
        email: z.string().email().max(320),
        timezone: z.string().min(1).max(64),
      })
      .strict(),
    location: z
      .object({ kind: z.string().min(1).max(64), location: z.string().max(500).optional() })
      .strict()
      .optional(),
  })
  .strict()
const cancelArgs = z.object({ accountId: id, eventId: id, reason: why }).strict()
const rescheduleArgs = z.object({ accountId: id, eventId: id, start: when, reason: why }).strict()
const noShowArgs = z
  .object({ accountId: id, eventId: id, inviteeId: id, noShow: z.boolean() })
  .strict()

type Run = (caller: CalendlyCaller, args: Record<string, unknown>) => Promise<unknown>

/** The runs of the action tools, for the tool module to wrap with its caller checks. */
export function calendlyActionRuns(calendly: CalendlyDeps): Record<string, Run> {
  return {
    [CALENDLY_ACTION_TOOLS.book]: ({ owner, actor }, raw) =>
      bookMeeting(owner, bookArgs.parse(raw), actor, calendly),
    [CALENDLY_ACTION_TOOLS.cancel]: ({ owner, actor }, raw) =>
      cancelMeeting(owner, cancelArgs.parse(raw), actor, calendly),
    [CALENDLY_ACTION_TOOLS.reschedule]: ({ owner, actor }, raw) =>
      rescheduleMeeting(owner, rescheduleArgs.parse(raw), actor, calendly),
    [CALENDLY_ACTION_TOOLS.noShow]: ({ owner, actor }, raw) =>
      setNoShow(owner, noShowArgs.parse(raw), actor, calendly),
  }
}
