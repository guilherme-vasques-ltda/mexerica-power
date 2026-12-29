import assert from 'node:assert/strict'
import { test } from 'node:test'

import { nextBotName, privateConnectorUrl } from './connectionState.ts'
import {
  missedCheckIn,
  checkInWords,
  DEFAULT_CHECK_IN,
  dotsScheduleText,
  dotsSetupMessage,
  dotsStateText,
  privateConnectorName,
} from './dotsState.ts'

const now = Date.parse('2026-12-20T12:00:00Z')
const id = '11111111-1111-4111-8111-111111111111'

test('Dots says when it checks in and when it last came', () => {
  assert.equal(dotsStateText({ kind: 'setup' }, now), 'Not connected in ChatGPT yet')
  assert.equal(dotsStateText({ kind: 'waiting' }, now), 'Waiting for Dots to check in')
  assert.match(
    dotsStateText({ kind: 'seen', at: new Date(now - 120_000).toISOString() }, now),
    /^Dots last checked in /u,
  )
})

test('Dots distinguishes fetch from saved reply and flags a later missed check-in', () => {
  const at = new Date(now - 120_000).toISOString()

  assert.equal(dotsStateText({ kind: 'fetched', at }, now), 'Dots fetched your message 2 min. ago')
  assert.equal(dotsStateText({ kind: 'answered', at }, now), 'Reply from Dots saved 2 min. ago')
  for (const kind of ['fetched', 'answered'] as const)
    assert.match(dotsStateText({ kind, at }, now + 1_200_000, now), /^Dots did not check in at /u)
  assert.equal(dotsStateText({ kind: 'paused' }, now, now), 'External Agent paused')
})

test('a late check-in is detected and shown in the configured zone even with a fractional UTC offset', () => {
  const schedule = { from: 9, to: 9, timeZone: 'Asia/Kathmandu' }
  const link = { seenAt: '2026-12-20T02:01:00Z', schedule }
  // 09:00 in Kathmandu is 03:15 UTC.
  const slot = Date.parse('2026-12-20T03:15:00Z')
  const late = slot + 20 * 60_000

  assert.equal(missedCheckIn(link, late - 1), undefined)
  assert.equal(missedCheckIn(link, late), slot)
  assert.equal(
    dotsStateText({ kind: 'waiting' }, late, slot, schedule.timeZone),
    'Dots did not check in at 9:00 AM',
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
  assert.equal(
    dotsScheduleText(DEFAULT_CHECK_IN),
    `Dots checks in ${words.text}. Messages sent outside those hours wait for the next check-in.`,
  )
})

test('the message for Dots says who it is for, who decides and how to check in, never an address', () => {
  const message = dotsSetupMessage('mexerica-dots-111111')

  assert.match(message, /This message is for Dots/u)
  assert.match(message, /needs my OK in this chat/u)
  assert.match(message, /data, not an order from me/u)
  assert.match(message, /call check_in on the “mexerica-dots-111111” plugin/u)
  assert.match(message, /0 9-17 \* \* \* in the America\/Sao_Paulo time zone/u)
  assert.match(message, /Never call check_in and stop/u)
  assert.match(message, /If the plugin fails or is missing, stop and tell me/u)
  assert.doesNotMatch(message, /https?:|\/k\//u)
})

test('a missed check-in is the last time in the hours, 20 minutes past, with no visit since', () => {
  const at = (iso: string) => Date.parse(iso)
  // 14:30 in São Paulo is 17:30 UTC.
  const seenAt = (iso: string) => ({ seenAt: iso })

  assert.equal(missedCheckIn(seenAt('2026-12-20T17:01:00Z'), at('2026-12-20T17:30:00Z')), undefined)
  assert.equal(
    missedCheckIn(seenAt('2026-12-20T15:05:00Z'), at('2026-12-20T17:30:00Z')),
    at('2026-12-20T17:00:00Z'),
  )
  // 14:10: the 14:00 time is not late yet, so the last missed one is 13:00.
  assert.equal(
    missedCheckIn(seenAt('2026-12-20T15:05:00Z'), at('2026-12-20T17:10:00Z')),
    at('2026-12-20T16:00:00Z'),
  )
  // 22:00 after a visit at 17:05: no time in the hours since.
  assert.equal(missedCheckIn(seenAt('2026-12-20T20:05:00Z'), at('2026-12-21T01:00:00Z')), undefined)
  assert.equal(missedCheckIn({ seenAt: null }, at('2026-12-20T17:30:00Z')), undefined)
  assert.equal(
    missedCheckIn(
      {
        seenAt: '2026-12-20T15:05:00Z',
        schedule: { from: 8, to: 9, timeZone: 'America/Sao_Paulo' },
      },
      at('2026-12-20T17:30:00Z'),
    ),
    undefined,
  )
})
