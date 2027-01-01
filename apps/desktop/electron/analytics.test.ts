// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What leaves this computer, read from the request itself: only the network is fake.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { beforeEach, mock, test } from 'node:test'

import { REDACTION_CASES } from '../../../packages/redaction/src/cases.ts'
import { USAGE_EVENTS, USAGE_WITH_EVERY_EVENT } from '../shared/mexerica/usage-data.ts'

import type * as Analytics from './analytics.ts'

type Item = {
  event: string
  timestamp: string
  distinct_id: string
  properties: Record<string, unknown>
}

const requests: { url: string; body: string }[] = []
let launches = 0
let file = ''
let cloud = true
let account: string | null = 'ana'

const items = () => requests.flatMap(({ body }) => (JSON.parse(body) as { batch: Item[] }).batch)
const keyOf = (name: string) => createHash('sha256').update(name).digest('hex')
const saved = () =>
  (JSON.parse(readFileSync(file, 'utf8')) as Record<string, Record<string, unknown>>)[keyOf('ana')]

/** The module as at a launch of a build given these options. */
async function launch(options: { key?: string; host?: string } = {}): Promise<typeof Analytics> {
  process.env.POSTHOG_KEY = options.key ?? 'test-project-key'
  process.env.POSTHOG_HOST = options.host ?? 'https://usage.example.test'
  const mod = (await import(`./analytics.ts?launch=${String(++launches)}`)) as typeof Analytics

  mod.startUsageData({ file, version: '1.2.3', isCloud: () => cloud, account: () => account })

  return mod
}

beforeEach(() => {
  file = path.join(mkdtempSync(path.join(tmpdir(), 'usage-data-')), 'usage-data.json')
  cloud = true
  account = 'ana'
  requests.length = 0
  mock.method(globalThis, 'fetch', (url: string, init: { body: string }) => {
    requests.push({ url, body: init.body })

    return Promise.resolve(new Response('{}'))
  })
})

test('nothing is sent before the person turns it on, and again after turning it off', async () => {
  const analytics = await launch()

  analytics.captureMain('agent_chat_started')
  await analytics.shutdownMainAnalytics()
  assert.equal(requests.length, 0)

  assert.equal(analytics.setUsageData(true).send, true)
  analytics.captureMain('agent_chat_started')
  analytics.setUsageData(false)
  await analytics.shutdownMainAnalytics()
  assert.equal(requests.length, 0, 'what was waiting is dropped')
})

test('a build with no key or no server never asks, counts a day or sends', async () => {
  for (const options of [{ key: '' }, { host: '' }, { host: 'http://usage.example.test' }]) {
    const yes = { send: true, days: 9, lastDay: '2026-01-01' }

    writeFileSync(file, JSON.stringify({ [keyOf('ana')]: yes }))
    const analytics = await launch(options)

    analytics.noteUsageDay()
    analytics.captureMain('agent_chat_started')
    await analytics.shutdownMainAnalytics()
    assert.equal(analytics.usageDataState().available, false)
    assert.equal(analytics.askUsageData(), false)
    assert.equal(saved().days, 9)
    assert.equal(requests.length, 0)
  }
})

test('a server of the person’s own gets no usage data, even with a saved yes', async () => {
  const analytics = await launch()

  analytics.setUsageData(true)
  cloud = false
  analytics.captureMain('agent_chat_started')
  await analytics.shutdownMainAnalytics()
  assert.equal(analytics.usageDataState().available, false)
  assert.equal(requests.length, 0)
})

test('the question comes on the third day of use, once, and showing it already saves a no', async () => {
  const analytics = await launch()

  analytics.noteUsageDay(new Date(2026, 0, 30))
  analytics.noteUsageDay(new Date(2026, 0, 30, 23))
  analytics.noteUsageDay(new Date(2026, 0, 31))
  assert.equal(analytics.askUsageData(), false)
  analytics.noteUsageDay(new Date(2026, 1, 1))
  assert.equal(analytics.askUsageData(), true)
  assert.equal(saved().send, false)
  assert.equal(analytics.askUsageData(), false)
  assert.equal((await launch()).askUsageData(), false, 'not after a restart either')
})

test('whoever already chose in Settings is never asked', async () => {
  const analytics = await launch()

  analytics.setUsageData(true)
  analytics.setUsageData(false)
  for (const day of [1, 2, 3, 4]) analytics.noteUsageDay(new Date(2026, 0, day))
  assert.equal(analytics.askUsageData(), false)
})

test('a yes belongs to the account that gave it', async () => {
  const analytics = await launch()

  analytics.setUsageData(true)
  analytics.captureMain('agent_chat_started')
  account = 'bruno'
  assert.equal(analytics.usageDataState().send, false)
  analytics.captureMain('agent_chat_started')
  await analytics.shutdownMainAnalytics()
  assert.equal(requests.length, 0, 'nothing of either account leaves')
  for (const day of [1, 2, 3]) analytics.noteUsageDay(new Date(2026, 0, day))
  assert.equal(analytics.askUsageData(), true, 'and this one gets its own question')

  account = null
  assert.equal(analytics.usageDataState().available, false)
  assert.equal(analytics.setUsageData(true).send, false)

  account = 'ana'
  assert.equal(analytics.usageDataState().send, true)
  assert.ok(!/ana|bruno/u.test(readFileSync(file, 'utf8')))
})

test('two accounts that said yes never share the random number', async () => {
  const analytics = await launch()

  for (account of ['ana', 'bruno']) {
    analytics.setUsageData(true)
    analytics.captureMain('agent_chat_started')
    await analytics.shutdownMainAnalytics()
  }
  assert.equal(new Set(items().map((item) => item.distinct_id)).size, 2)
})

test('a request carries the listed fields and nothing else, with no saved identifier', async () => {
  const first = await launch()

  first.setUsageData(true)
  first.captureMain('agent_message_sent', { file_count: 2, message_length: 40, team_id: 't1' })
  first.captureMain('agent_authorization_decided', { tool_name: 'shell' })
  first.captureMain('constructor', {})
  await first.shutdownMainAnalytics()
  const second = await launch()

  second.captureMain('app_quit', { minutes: 12.4 })
  await second.shutdownMainAnalytics()

  assert.equal(requests[0].url, 'https://usage.example.test/batch/')
  const [message, quit] = items()

  assert.equal(items().length, 2)
  assert.deepEqual(message.properties, {
    file_count: 2,
    version: '1.2.3',
    platform: process.platform,
    arch: process.arch,
    $process_person_profile: false,
    $geoip_disable: true,
    $ip: '0.0.0.0',
  })
  assert.equal(quit.properties.minutes, 12)
  assert.notEqual(message.distinct_id, quit.distinct_id)
  assert.ok(!readFileSync(file, 'utf8').includes(message.distinct_id))
  assert.deepEqual(Object.keys(message).toSorted(), [
    'distinct_id',
    'event',
    'properties',
    'timestamp',
  ])
  // The list shown to the person names each of them.
  assert.deepEqual([...USAGE_WITH_EVERY_EVENT].toSorted(), [
    'arch',
    'opening',
    'platform',
    'timestamp',
    'version',
  ])
})

test('the time that goes along has only the hour', async () => {
  const analytics = await launch()

  analytics.setUsageData(true)
  analytics.captureMain('agent_chat_started')
  await analytics.shutdownMainAnalytics()
  const [{ timestamp }] = items()

  assert.match(timestamp, /T\d{2}:00:00\.000Z$/u)
})

test('what waits is dropped when the server changes before it is sent', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const analytics = await launch()

  analytics.setUsageData(true)
  analytics.captureMain('agent_chat_started')
  cloud = false
  t.mock.timers.tick(60_000)
  assert.equal(requests.length, 0)

  cloud = true
  analytics.captureMain('agent_chat_started')
  t.mock.timers.tick(60_000)
  assert.equal(items().length, 1)
})

test('text put in any field of any event never leaves', async () => {
  const analytics = await launch()

  analytics.setUsageData(true)
  for (const { input } of REDACTION_CASES) {
    for (const [name, fields] of Object.entries(USAGE_EVENTS)) {
      const props = Object.fromEntries(
        [...Object.keys(fields), 'message', 'error', 'path'].map((key) => [key, input]),
      )

      analytics.captureMain(name, props)
    }
    const error = new Error(input)

    error.name = input
    analytics.captureMainException(error, { kind: input, detail: input })
    await analytics.shutdownMainAnalytics()
  }
  const allowed = new Set(
    Object.values(USAGE_EVENTS).flatMap((fields) =>
      Object.values(fields).flatMap((field) => ('values' in field ? [...field.values] : [])),
    ),
  )

  assert.ok(items().length > REDACTION_CASES.length)
  for (const { properties } of items()) {
    for (const [key, value] of Object.entries(properties)) {
      if (['version', 'platform', 'arch', '$ip'].includes(key)) continue
      if (typeof value === 'string')
        assert.ok(value === 'other' || allowed.has(value as never), `${key}: ${value}`)
    }
  }
})

test('a server that does not answer never reaches the app, and the batch is not kept', async () => {
  const analytics = await launch()

  analytics.setUsageData(true)
  mock.method(globalThis, 'fetch', () => Promise.reject(new Error('offline')))
  analytics.captureMain('agent_chat_started')
  await analytics.shutdownMainAnalytics()
  mock.method(globalThis, 'fetch', () => assert.fail('sent again'))
  await analytics.shutdownMainAnalytics()
})
