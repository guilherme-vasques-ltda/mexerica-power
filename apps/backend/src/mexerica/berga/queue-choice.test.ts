import { expect, spyOn, test } from 'bun:test'

import { config } from '@/config'

import * as queues from './agent-queues'
import * as hooks from './hooks'
import { overviewDescription, overviewInput, queueChoice, recheckQueue } from './queue-choice'

import type { BergaBot } from './routing-catalog'

const scope = { teamId: 'team', userId: 'owner' }
const check = { botId: 'ana', requiredCapabilities: ['revisão de texto'] }
const specialist = (botId: string, changes: Partial<BergaBot> = {}): BergaBot => ({
  botId,
  name: botId,
  access: 'delegate',
  owned: true,
  capabilities: check.requiredCapabilities,
  delegationCapabilities: check.requiredCapabilities,
  ready: true,
  busy: false,
  checkedAt: '',
  summary: '',
  ...changes,
})
const queue = (botId: string, queued = 0, inProgress: string[] = [], needsUser = 0) => ({
  botId,
  queued,
  inProgress,
  needsUser,
})

const chosen = specialist('ana', { busy: true })
const valid = specialist('bia')
const loaded = queue('ana', 1, ['running'])
const clear = queue('bia')

test('an eligible Agent with two accepted steps can keep the work or offer one free peer', () => {
  expect(queueChoice([chosen, valid], [loaded, clear], check)).toEqual({
    chosen: { botId: 'ana', name: 'ana', workCount: 2 },
    alternative: { botId: 'bia', name: 'bia' },
  })
  expect(queueChoice([chosen, valid], [queue('ana', 1, [], 3), clear], check)).toBeNull()
})

test('group access, missing configured skills or unverified availability cannot substitute', () => {
  for (const substitute of [
    specialist('bia', { access: 'group', owned: false }),
    specialist('bia', { owned: false }),
    specialist('bia', { delegationCapabilities: undefined }),
    specialist('bia', { delegationCapabilities: ['resumo livre'] }),
    specialist('bia', { busy: true }),
    specialist('bia', { ready: false }),
  ]) {
    expect(queueChoice([chosen, substitute], [loaded, clear], check)).toBeNull()
  }
  expect(queueChoice([chosen, valid], [loaded, queue('bia', 0, [], 1)], check)).toBeNull()
  expect(queueChoice([chosen, valid], [loaded], check)).toBeNull()
  expect(
    queueChoice([chosen, valid], [loaded, clear], { ...check, requiredCapabilities: [] }),
  ).toBeNull()
})

test('ambiguity or a changed alternative after the question yields no recommendation', () => {
  const other = specialist('duda')

  expect(queueChoice([chosen, valid, other], [loaded, clear, queue('duda')], check)).toBeNull()
  expect(
    queueChoice([chosen, other], [loaded, queue('duda')], { ...check, alternativeId: 'bia' }),
  ).toBeNull()
})

test('checks detect newly queued work and a once-available alternative becoming busy', async () => {
  const catalogBerga = async () => [chosen, valid, specialist('shared', { access: 'group' })]
  const dispatchBerga = () => {
    throw new Error('a queue lookup must never start work')
  }

  using catalog = spyOn(hooks, 'berga').mockReturnValue({ catalogBerga, dispatchBerga } as never)
  using read = spyOn(queues, 'agentQueues')
    .mockResolvedValueOnce([queue('ana'), clear])
    .mockResolvedValueOnce([loaded, clear])
    .mockResolvedValueOnce([loaded, queue('bia', 1)])

  expect((await recheckQueue(scope, check)).queueChoice).toBeNull()
  expect((await recheckQueue(scope, check)).queueChoice?.alternative.botId).toBe('bia')
  expect((await recheckQueue(scope, { ...check, alternativeId: 'bia' })).queueChoice).toBeNull()
  expect(catalog).toHaveBeenCalledTimes(3)
  expect(read).toHaveBeenCalledTimes(3)
  expect(read).toHaveBeenCalledWith(scope, ['ana', 'bia'], undefined, 'unpaused')
})

test('turning the suggestion off removes the optional check and preserves ordinary reads', () => {
  const flag = config.mexericaBergaQueueChoice

  try {
    Object.assign(config, { mexericaBergaQueueChoice: false })
    expect(overviewInput().safeParse({ checkQueue: check }).success).toBe(false)
    expect(overviewInput().safeParse({}).success).toBe(true)
    expect(overviewDescription()).not.toContain('checkQueue')
  } finally {
    Object.assign(config, { mexericaBergaQueueChoice: flag })
  }
})
