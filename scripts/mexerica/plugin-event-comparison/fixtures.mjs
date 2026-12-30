// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { pollCalendar, calendarReminders } from './calendar.mjs'
import { compareEvents, composioRecord } from './compare.mjs'
import { pollGmail } from './gmail.mjs'

export const baseTime = Date.parse('2025-01-15T14:00:00.000Z')
export const account = 'sample-account'
export const calendarId = 'sample-calendar'
export const subscriptions = [
  { id: 'inbox-rule', labelIds: ['INBOX'] },
  { id: 'all-mail-rule', labelIds: [] },
]
export const messageIds = Array.from({ length: 51 }, (_, i) => `mail-${i + 1}`)
export const gmailPage = (ids, historyId, nextPageToken) => ({
  history: [{ id: historyId, messagesAdded: ids.map((id) => ({ message: { id } })) }],
  nextPageToken,
  historyId,
})

export function gmailFixture() {
  return {
    async profile() {
      return { historyId: '90071992547409931001' }
    },
    async messages() {
      return { messages: [{ id: 'old-mail' }] }
    },
    async message(id) {
      return { id, labelIds: ['INBOX'], internalDate: String(baseTime + 60_000) }
    },
    async history({ startHistoryId, pageToken }) {
      if (startHistoryId === '90071992547409931001') return gmailPage([], '90071992547409931002')
      if (startHistoryId === '90071992547409931003') return gmailPage([], '90071992547409931003')
      if (pageToken === 'second')
        return gmailPage([messageIds[0], ...messageIds.slice(50)], '90071992547409931003')

      return gmailPage(messageIds.slice(0, 50), '90071992547409931003', 'second')
    },
  }
}

export const calendarEvent = (id, etag, dateTime) => ({
  id,
  etag,
  status: 'confirmed',
  start: { dateTime },
})

export function calendarFixture() {
  const instance = calendarEvent('weekly_20250115', 'v1', '2025-01-15T14:30:00Z')

  return {
    async events({ syncToken, pageToken }) {
      if (!syncToken)
        return {
          items: [instance, calendarEvent('to-cancel', 'v1', '2025-01-15T14:10:00Z')],
          nextSyncToken: 'initial',
        }
      if (!pageToken)
        return {
          items: [{ ...instance, etag: 'v2', start: { dateTime: '2025-01-15T14:15:00Z' } }],
          nextPageToken: 'second',
        }

      return {
        items: [
          { id: 'to-cancel', status: 'cancelled' },
          calendarEvent('created', 'v1', '2025-01-15T15:00:00Z'),
        ],
        nextSyncToken: 'after-change',
      }
    },
  }
}

function referenceEvents(observedAt) {
  const emails = subscriptions.flatMap(({ id: rule }) =>
    messageIds.slice(0, 50).map((id) =>
      composioRecord({
        payload: { event: 'gmail.new_message', message_id: id },
        account,
        scope: rule,
        observedAt: observedAt + 500,
        deliveryId: `${rule}-${id}`,
      }),
    ),
  )
  const calendar = [
    ['event_updated', 'weekly_20250115', 1000],
    ['event_created', 'created', 1000],
    ['event_canceled', 'to-cancel', 30_000],
    ['event_starting_soon', 'weekly_20250115', 4 * 60_000 + 500],
    ['event_created', 'reference-only', 1000],
  ].map(([event, id, offset]) =>
    composioRecord({
      payload: { event: `google-calendar.${event}`, event_id: id },
      account,
      scope: calendarId,
      observedAt: observedAt + offset,
      deliveryId: `${event}-${id}`,
    }),
  )

  return [...emails, emails[0], ...calendar]
}

export async function demo() {
  const gmail = gmailFixture()
  const calendar = calendarFixture()
  const mailOptions = { account, subscriptions, observedAt: baseTime }
  const calendarOptions = { account, calendarId, observedAt: baseTime }
  const mailBaseline = await pollGmail(gmail, mailOptions)
  const calendarBaseline = await pollCalendar(calendar, calendarOptions)
  const observedAt = baseTime + 60_000
  const mail = await pollGmail(gmail, {
    ...mailOptions,
    observedAt,
    checkpoint: mailBaseline.checkpoint,
  })
  const changes = await pollCalendar(calendar, {
    ...calendarOptions,
    observedAt,
    checkpoint: calendarBaseline.checkpoint,
  })
  const reminders = calendarReminders(changes.checkpoint, {
    ...calendarOptions,
    now: baseTime + 5 * 60_000,
    minutesBeforeStart: 10,
  })
  const comparison = compareEvents(
    [...mail.events, ...changes.events, ...reminders.events],
    referenceEvents(observedAt),
    5000,
  )

  return comparison
}
