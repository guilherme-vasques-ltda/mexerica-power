// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { calendarReminders, pollCalendar } from './calendar.mjs'
import { compareEvents, composioRecord } from './compare.mjs'
import {
  account,
  baseTime,
  calendarEvent,
  calendarFixture,
  calendarId,
  demo,
  gmailFixture,
  gmailPage,
  messageIds,
  subscriptions,
} from './fixtures.mjs'
import { pollGmail } from './gmail.mjs'
import { ProviderError } from './pages.mjs'

const mailOptions = { account, subscriptions, observedAt: baseTime }
const calendarOptions = { account, calendarId, observedAt: baseTime }

test('Gmail starts from a silent baseline and counts 51 additions once for each rule', async () => {
  const provider = gmailFixture()
  const first = await pollGmail(provider, mailOptions)

  assert.deepEqual(first.events, [])
  const second = await pollGmail(provider, { ...mailOptions, checkpoint: first.checkpoint })

  assert.equal(second.events.length, 102)
  assert.equal(second.checkpoint.cursor, '90071992547409931003')
  assert.equal(new Set(second.events.map(({ id }) => id)).size, 51)
  assert.equal(new Set(second.events.map(({ deliveryId }) => deliveryId)).size, 102)
  assert.equal(second.events.filter(({ id }) => id === messageIds[50]).length, 2)
  const retry = await pollGmail(provider, {
    ...mailOptions,
    checkpoint: { ...second.checkpoint, cursor: first.checkpoint.cursor },
  })

  assert.deepEqual(retry.events, [])
})

test('Gmail rejects a checkpoint from another account and repeated subscription IDs', async () => {
  const provider = gmailFixture()
  const { checkpoint } = await pollGmail(provider, mailOptions)

  await assert.rejects(
    pollGmail(provider, { ...mailOptions, account: 'other-account', checkpoint }),
    /checkpoint account differs/u,
  )
  await assert.rejects(
    pollGmail(provider, {
      ...mailOptions,
      subscriptions: [subscriptions[0], subscriptions[0]],
      checkpoint,
    }),
    /subscription IDs must be unique/u,
  )
})

test('a page or message failure leaves the Gmail checkpoint available for a complete retry', async () => {
  const provider = gmailFixture()
  const { checkpoint } = await pollGmail(provider, mailOptions)
  const frozen = structuredClone(checkpoint)
  const history = provider.history
  const message = provider.message

  provider.history = (args) => {
    if (args.pageToken) throw new ProviderError(500)

    return history(args)
  }
  await assert.rejects(pollGmail(provider, { ...mailOptions, checkpoint }), ProviderError)
  assert.deepEqual(checkpoint, frozen)
  provider.history = history
  provider.message = (id) => {
    if (id === messageIds[50]) throw new ProviderError(500)

    return message(id)
  }
  await assert.rejects(pollGmail(provider, { ...mailOptions, checkpoint }), ProviderError)
  assert.deepEqual(checkpoint, frozen)
  provider.message = message
  assert.equal((await pollGmail(provider, { ...mailOptions, checkpoint })).events.length, 102)
})

test('Gmail 404 scans the mailbox and drains history recorded during that scan', async () => {
  const provider = gmailFixture()
  const { checkpoint } = await pollGmail(provider, mailOptions)
  const calls = []

  provider.profile = async () => ({ historyId: 'scan-begin' })
  provider.messages = async ({ pageToken }) =>
    pageToken
      ? { messages: [{ id: 'after-checkpoint' }, { id: 'snapshot-only' }] }
      : { messages: [{ id: 'old-mail' }, { id: 'unclassified-mail' }], nextPageToken: 'next' }
  provider.message = async (id) => ({
    id,
    labelIds: id === 'during-scan' ? [] : ['INBOX'],
    internalDate: String(id === 'unclassified-mail' ? baseTime - 60_000 : baseTime + 5),
  })
  provider.history = async ({ startHistoryId }) => {
    calls.push(startHistoryId)
    if (startHistoryId === checkpoint.cursor) throw new ProviderError(404)

    return gmailPage(['during-scan', 'after-checkpoint'], 'scan-end')
  }
  const recovered = await pollGmail(provider, { ...mailOptions, checkpoint })

  assert.deepEqual(calls, [checkpoint.cursor, 'scan-begin'])
  assert.equal(recovered.checkpoint.cursor, 'scan-end')
  assert.deepEqual(recovered.recovery, { expired: true, unclassified: ['unclassified-mail'] })
  assert.deepEqual(
    recovered.events.map(({ id, scope }) => [id, scope]),
    [
      ['snapshot-only', 'inbox-rule'],
      ['snapshot-only', 'all-mail-rule'],
      ['during-scan', 'all-mail-rule'],
      ['after-checkpoint', 'inbox-rule'],
      ['after-checkpoint', 'all-mail-rule'],
    ],
  )
})

test('Calendar pages create, move and cancel individual occurrences before scheduling reminders', async () => {
  const provider = calendarFixture()
  const baseline = await pollCalendar(provider, calendarOptions)
  const delta = await pollCalendar(provider, {
    ...calendarOptions,
    checkpoint: baseline.checkpoint,
  })
  const remind = {
    account,
    calendarId,
    minutesBeforeStart: 10,
    now: baseTime + 5 * 60_000,
  }

  assert.deepEqual(baseline.events, [])
  assert.equal(delta.checkpoint.cursor, 'after-change')
  assert.deepEqual(
    delta.events.map(({ kind, id }) => [kind, id]),
    [
      ['google-calendar.event_updated', 'weekly_20250115'],
      ['google-calendar.event_canceled', 'to-cancel'],
      ['google-calendar.event_created', 'created'],
    ],
  )
  assert.deepEqual(
    calendarReminders(delta.checkpoint, { ...remind, now: remind.now - 1 }).events,
    [],
  )
  const due = calendarReminders(delta.checkpoint, remind)

  assert.deepEqual(
    due.events.map(({ id }) => id),
    ['weekly_20250115'],
  )
  assert.deepEqual(calendarReminders(due.checkpoint, remind).events, [])
  assert.deepEqual(
    calendarReminders(delta.checkpoint, { ...remind, now: baseTime + 16 * 60_000 }).events,
    [],
  )
})

test('Calendar checkpoints can only be used for the account and calendar that created them', async () => {
  const provider = calendarFixture()
  const { checkpoint } = await pollCalendar(provider, calendarOptions)
  const others = [
    { ...calendarOptions, account: 'other-account' },
    { ...calendarOptions, calendarId: 'other-calendar' },
  ]

  for (const options of others) {
    await assert.rejects(
      pollCalendar(provider, { ...options, checkpoint }),
      /checkpoint account or calendar differs/u,
    )
    assert.throws(
      () => calendarReminders(checkpoint, { ...options, now: baseTime, minutesBeforeStart: 10 }),
      /checkpoint account or calendar differs/u,
    )
  }
})

test('Calendar rejects an incomplete page stream and recovers an expired calendar token', async () => {
  const provider = calendarFixture()
  const { checkpoint } = await pollCalendar(provider, calendarOptions)
  const frozen = structuredClone(checkpoint)
  const events = provider.events

  provider.events = (args) => {
    if (args.pageToken) throw new ProviderError(500)

    return events(args)
  }
  await assert.rejects(pollCalendar(provider, { ...calendarOptions, checkpoint }), ProviderError)
  assert.deepEqual(checkpoint, frozen)
  provider.events = async ({ syncToken }) => {
    if (syncToken) throw new ProviderError(410)

    return {
      nextSyncToken: 'fresh',
      items: [calendarEvent('weekly_20250115', 'v2', '2025-01-15T14:15:00Z')],
    }
  }
  const result = await pollCalendar(provider, { ...calendarOptions, checkpoint })

  assert.equal(result.recovered, true)
  assert.equal(result.checkpoint.cursor, 'fresh')
  assert.deepEqual(
    result.events.map(({ kind }) => kind),
    ['google-calendar.event_updated', 'google-calendar.event_canceled'],
  )
})

test('comparison detects gaps, delays and duplicates for the same account, rule and provider id', async () => {
  const result = await demo()

  assert.equal(result.matches.length, 104)
  assert.equal(result.onlyDirect.length, 2)
  assert.equal(result.onlyComposio.length, 1)
  assert.equal(result.duplicateDirect.length, 0)
  assert.equal(result.duplicateComposio.length, 1)
  const [late] = result.matches.filter(({ outsideTolerance }) => outsideTolerance)

  assert.equal(late.deltaMs, -30_000)
  assert.equal(late.direct.kind, 'google-calendar.event_canceled')
  const sameId = composioRecord({
    payload: { event: 'gmail.new_message', message_id: 'same-id' },
    account,
    scope: 'inbox-rule',
    observedAt: baseTime,
    deliveryId: 'provider-receipt',
  })
  const differentAccount = compareEvents([sameId], [{ ...sameId, account: 'sample-other' }], 5000)

  assert.equal(differentAccount.matches.length, 0)
  assert.equal(differentAccount.onlyDirect.length, 1)
  assert.equal(differentAccount.onlyComposio.length, 1)
})
