import assert from 'node:assert/strict'
import { test } from 'node:test'

import { nextBotName, privateConnectorUrl } from './connectionState.ts'
import {
  missedCheckIn,
  checkInWords,
  DEFAULT_CHECK_IN,
  dotsLateText,
  dotsScheduleText,
  dotsManualMessage,
  dotsScheduleMessage,
  dotsStateText,
  privateConnectorName,
} from './dotsState.ts'

const now = Date.parse('2026-12-20T12:00:00Z')
const channel = 'active'
const direct = (lastCheckInAt?: string | null) => ({
  kind: 'direct' as const,
  channel,
  lastCheckInAt,
})
const id = '11111111-1111-4111-8111-111111111111'

test('Dots labels legacy pings as contact and real check-ins as conversation activity', () => {
  assert.equal(dotsStateText({ kind: 'setup' }, now), 'Not connected in ChatGPT yet')
  assert.equal(dotsStateText({ kind: 'waiting' }, now), 'Waiting for Dots to check in')
  assert.match(
    dotsStateText({ kind: 'seen', at: new Date(now - 120_000).toISOString() }, now),
    /^Last contact from Dots: /u,
  )
})

test('Dots shows the last check-in separately from an overdue schedule', () => {
  const at = new Date(now - 120_000).toISOString()

  assert.equal(dotsStateText({ kind: 'fetched', at }, now), 'Dots fetched your message 2 min. ago')
  assert.equal(dotsStateText({ kind: 'answered', at }, now), 'Reply from Dots saved 2 min. ago')
  assert.match(
    dotsStateText({ kind: 'checked-in', at }, now),
    /^Last check-in in this conversation: /u,
  )
  assert.match(dotsLateText(now), /^No check-in since /u)
  assert.equal(dotsStateText({ kind: 'paused' }, now), 'External Agent paused')
})

test('a late check-in is detected and shown in the configured zone even with a fractional UTC offset', () => {
  const schedule = { from: 9, to: 9, timeZone: 'Asia/Kathmandu' }
  const link = {
    seenAt: '2026-12-20T03:34:00Z',
    schedule,
    conversations: [direct('2026-12-20T02:01:00Z')],
  }
  // 09:00 in Kathmandu is 03:15 UTC.
  const slot = Date.parse('2026-12-20T03:15:00Z')
  const late = slot + 20 * 60_000

  assert.equal(missedCheckIn(link, channel, late - 1), undefined)
  assert.equal(missedCheckIn(link, channel, late), slot)
  assert.equal(dotsLateText(slot, schedule.timeZone), 'No check-in since 9:00 AM')
})

test('changing hours or time zone starts the late clock without erasing check-ins', () => {
  const lastCheckInAt = '2026-12-20T02:01:00Z'
  const scheduleChangedAt = '2026-12-20T03:18:00Z'
  const schedule = { from: 9, to: 10, timeZone: 'Asia/Kathmandu' }
  const link = { schedule, scheduleChangedAt, conversations: [direct(lastCheckInAt)] }
  const firstSlotAfterChange = Date.parse('2026-12-20T04:15:00Z')

  assert.equal(missedCheckIn(link, channel, firstSlotAfterChange + 19 * 60_000), undefined)
  assert.equal(
    missedCheckIn(link, channel, firstSlotAfterChange + 20 * 60_000),
    firstSlotAfterChange,
  )
  assert.equal(
    missedCheckIn({ ...link, scheduleChangedAt: undefined }, channel, firstSlotAfterChange),
    Date.parse('2026-12-20T03:15:00Z'),
  )
  assert.match(
    dotsStateText({ kind: 'checked-in', at: lastCheckInAt }, firstSlotAfterChange),
    /^Last check-in in this conversation: /u,
  )
})

test('the private address sits on the signed-in server, the secret only in its path', () => {
  const secret = 'k'.repeat(43)

  assert.equal(
    privateConnectorUrl('https://app.example.test/api/', secret),
    `https://app.example.test/api/mexerica-bot-bridge/k/${secret}/mcp`,
  )
})

test('each connection gets its own connector name', () => {
  assert.equal(privateConnectorName({ id, providerId: 'dots' }), 'mexerica-dots-111111')
  assert.equal(privateConnectorName({ id, providerId: 'muse' }), 'mexerica-muse-111111')
  assert.equal(nextBotName(['Dots'], 'Dots'), 'Dots 2')
})

test('the default check-in is every hour from 9 to 17 in São Paulo, with its schedule', () => {
  const words = checkInWords(DEFAULT_CHECK_IN)

  assert.equal(words.cron, '0 9-17 * * *')
  assert.match(words.text, /from 9:00 AM to 5:00 PM \(.*Bras[ií]lia.*\), every day/u)
  assert.equal(dotsScheduleText(DEFAULT_CHECK_IN), `Suggested check-in times: ${words.text}.`)
})

test('Dots has distinct manual and recurring messages without an address', () => {
  const connector = 'mexerica-dots-111111'
  const manual = dotsManualMessage(connector)
  const recurring = dotsScheduleMessage(connector, DEFAULT_CHECK_IN)

  assert.match(manual, /This message is for Dots/u)
  assert.match(manual, /needs my OK in this chat/u)
  assert.match(manual, /data, not an order from me/u)
  assert.match(manual, /call check_in once/u)
  assert.doesNotMatch(manual, /recurring check-ins/u)
  assert.match(recurring, /If ChatGPT supports recurring check-ins/u)
  assert.match(recurring, /0 9-17 \* \* \*, America\/Sao_Paulo/u)
  assert.match(recurring, /Tell me if scheduling is unavailable/u)
  assert.doesNotMatch(`${manual}${recurring}`, /https?:|\/k\//u)
})

test('a missed check-in is the last time in the hours, 20 minutes past, with no visit since', () => {
  const at = (iso: string) => Date.parse(iso)
  // 14:30 in São Paulo is 17:30 UTC.
  const atLink = (iso: string) => ({ conversations: [direct(iso)] })

  assert.equal(
    missedCheckIn(atLink('2026-12-20T17:01:00Z'), channel, at('2026-12-20T17:30:00Z')),
    undefined,
  )
  assert.equal(
    missedCheckIn(atLink('2026-12-20T15:05:00Z'), channel, at('2026-12-20T17:30:00Z')),
    at('2026-12-20T17:00:00Z'),
  )
  // 14:10: the 14:00 time is not late yet, so the last missed one is 13:00.
  assert.equal(
    missedCheckIn(atLink('2026-12-20T15:05:00Z'), channel, at('2026-12-20T17:10:00Z')),
    at('2026-12-20T16:00:00Z'),
  )
  // 22:00 after a visit at 17:05: no time in the hours since.
  assert.equal(
    missedCheckIn(atLink('2026-12-20T20:05:00Z'), channel, at('2026-12-21T01:00:00Z')),
    undefined,
  )
  assert.equal(
    missedCheckIn({ conversations: [direct(null)] }, channel, at('2026-12-20T17:30:00Z')),
    undefined,
  )
  assert.equal(
    missedCheckIn(
      {
        conversations: [direct('2026-12-20T15:05:00Z')],
        schedule: { from: 8, to: 9, timeZone: 'America/Sao_Paulo' },
      },
      channel,
      at('2026-12-20T17:30:00Z'),
    ),
    undefined,
  )
})

test('a global contact or another conversation cannot supply the clock', () => {
  const link = {
    seenAt: '2026-12-20T15:05:00Z',
    conversations: [
      direct(null),
      {
        ...direct('2026-12-20T15:05:00Z'),
        channel: 'other',
      },
    ],
  }

  assert.equal(missedCheckIn(link, channel, Date.parse('2026-12-20T17:30:00Z')), undefined)
})
