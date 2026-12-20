import { expect, test } from 'bun:test'

import { keepDefaultModel, presetRuntime, usableDefaultModel } from './apply'

const preset = { runtimeId: 'rt-codex', model: 'gpt-6.3' }

test('the default is used only when its connection is one the person can reach', async () => {
  const reach = async (_team: string, runtimeId: string, userId: string) => {
    if (userId !== 'ana' || runtimeId !== 'rt-codex') throw new Error('runtime_not_found')
  }

  expect(await usableDefaultModel('team', 'ana', async () => preset, reach as never)).toEqual(
    preset,
  )
  expect(await usableDefaultModel('team', 'bia', async () => preset, reach as never)).toBeNull()
  expect(await usableDefaultModel('team', 'ana', async () => null, reach as never)).toBeNull()
  expect(
    await usableDefaultModel(
      'team',
      'ana',
      async () => {
        throw new Error('db down')
      },
      reach as never,
    ),
  ).toBeNull()
})

test('a Bot nobody placed goes to the default connection, except one only the app may place', () => {
  expect(presetRuntime(preset)).toBe('rt-codex')
  expect(presetRuntime(null)).toBeUndefined()
  expect(
    presetRuntime({
      runtimeId: 'local_ana_laptop_mexerica-engine_engine-0123abcd-0123-4567-89ab-0123456789ab',
      model: 'm',
    }),
  ).toBeUndefined()
})

test('only a new Bot on the default connection starts with the default model', async () => {
  const kept: unknown[] = []
  const keep = async (...args: unknown[]) => {
    kept.push(args)
  }
  const bot = { sessionId: 's1', teamId: 'team', userId: 'ana' }

  await keepDefaultModel({ ...bot, runtimeId: 'rt-codex' }, preset, keep as never)
  await keepDefaultModel({ ...bot, runtimeId: 'rt-claude' }, preset, keep as never)
  await keepDefaultModel({ ...bot }, preset, keep as never)
  await keepDefaultModel({ ...bot, runtimeId: 'rt-codex' }, null, keep as never)
  expect(kept).toEqual([['s1', 'team', { model: 'gpt-6.3' }, { actorId: 'ana', via: 'new_chat' }]])
})

test('a failure to keep the model never fails the new Bot', async () => {
  await keepDefaultModel(
    { sessionId: 's1', teamId: 'team', userId: 'ana', runtimeId: 'rt-codex' },
    preset,
    (async () => {
      throw new Error('db down')
    }) as never,
  )
})
