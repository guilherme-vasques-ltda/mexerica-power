import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'

import { createNoticePush } from '@/mexerica/notice-push'

import { createComputerAlerts } from './computer-alerts'

import type { Mock } from 'bun:test'

const MARKER = 'fixture-provider-detail'
const failing = () => Promise.reject(new Error(MARKER))
const deps = {
  credentials: () => ({}) as never,
  send: failing,
  devices: {
    listForUser: async () => [
      { platform: 'ios', token: 'iphone', environment: 'production' },
      { platform: 'android', token: 'android', projectId: 'p1' },
    ],
  } as never,
  now: () => 0,
  fcmProject: () => 'p1',
  sendFcm: failing,
}
let lines: string[]
let spies: Mock<typeof console.warn>[]

beforeEach(() => {
  lines = []
  spies = (['warn', 'error'] as const).map((level) =>
    spyOn(console, level).mockImplementation((line: string) => {
      lines.push(line)
    }),
  )
})
afterEach(() => {
  for (const spy of spies) spy.mockRestore()
})

test.each([
  [
    'a computer alert',
    () =>
      createComputerAlerts({ ...deps, subscribed: async () => true })('user-1', {
        deviceId: 'mac-1',
        state: 'offline',
        title: 'T',
        body: 'B',
      }),
  ],
  [
    'a phone notice',
    () =>
      createNoticePush(deps)('user-1', {
        kind: 'mexerica-test',
        about: 'review',
        teamId: 'team-1',
        key: 'key',
        alert: () => ({ title: 'T', body: 'B' }),
      }),
  ],
])('%s that fails is logged without the provider error', async (_name, push) => {
  await push()
  expect(new Set(lines.map((line) => (JSON.parse(line) as { event: string }).event))).toEqual(
    new Set(['push.apns.send_failed', 'push.fcm.send_failed']),
  )
  expect(lines.join()).not.toContain(MARKER)
})
