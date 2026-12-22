import assert from 'node:assert/strict'
import { test } from 'node:test'

import { autonomyByBot, botsWithoutRecord } from './autonomy-groups.ts'

import type { Autonomy, AutonomyLearning, AutonomyRule, BergaBot } from './types.ts'

const bot = (botId: string, extra: Partial<BergaBot> = {}): BergaBot => ({
  botId,
  name: botId,
  summary: '',
  ready: true,
  busy: false,
  capabilities: [],
  owned: true,
  ...extra,
})
const rule = (
  id: string,
  status: AutonomyRule['status'],
  originSessionId: string,
  origin = originSessionId,
): AutonomyRule => ({
  id,
  revision: 1,
  status,
  origin,
  originSessionId,
  approvedAt: [],
  uses: 0,
  kind: 'handoff',
  target: 'Other',
})
const learning = (id: string, originSessionId: string, count: number): AutonomyLearning => ({
  id,
  origin: originSessionId,
  originSessionId,
  approvedAt: Array.from({ length: count }, () => '2026-12-09T14:00:00Z'),
  kind: 'handoff',
  target: 'Other',
})
const autonomy = (extra: Partial<Autonomy>): Autonomy => ({
  rules: [],
  maxUses: 10,
  days: 30,
  ...extra,
})

test('every record shows once, under the Bot that asks, what waits on the person first', () => {
  const groups = autonomyByBot(
    autonomy({
      rules: [
        rule('1', 'paused', 'ended'),
        rule('2', 'active', 'inbox'),
        rule('3', 'suggested', 'agenda', 'Old name'),
        rule('4', 'revoked', 'inbox'),
        rule('5', 'expired', 'inbox'),
        rule('6', 'exhausted', 'inbox'),
      ],
      learning: [learning('7', 'inbox', 1), learning('8', 'inbox', 4), learning('9', 'new', 0)],
    }),
    [bot('agenda', { name: 'Agenda' })],
  )

  assert.deepEqual(
    groups.map(({ name, suggested, active, learning: counting, ended }) => [
      name,
      ...[suggested, active, counting, ended].map((rows) => rows.map((row) => row.id).join()),
    ]),
    [
      ['Agenda', '3', '', '', ''],
      ['inbox', '', '2', '8,7', '4,5,6'],
      ['new', '', '', '9', ''],
      ['ended', '', '', '', '1'],
    ],
  )
})

test('two Bots with the same name stay apart', () => {
  const groups = autonomyByBot(
    autonomy({ rules: [rule('1', 'active', 'a', 'Inbox'), rule('2', 'active', 'b', 'Inbox')] }),
    [],
  )

  assert.deepEqual(groups.map((group) => group.botId).sort(), ['a', 'b'])
})

test('only own Bots the server says have no record are listed as such', () => {
  const bots = [
    bot('inbox'),
    bot('quiet'),
    bot('teammate', { owned: false }),
    bot('group', { access: 'group' }),
  ]

  assert.deepEqual(botsWithoutRecord(autonomy({}), bots), [])
  assert.deepEqual(
    botsWithoutRecord(autonomy({ originIds: ['inbox'] }), bots).map((row) => row.botId),
    ['quiet'],
  )
})
