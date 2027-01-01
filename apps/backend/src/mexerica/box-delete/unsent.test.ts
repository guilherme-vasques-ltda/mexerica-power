import { expect, test } from 'bun:test'

import { unsentOnComputer } from './unsent'

import type { LocalRuntimeStatus } from '@/lib/agent/devices/local-runtime/protocol'

const ids = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222']
const box = { userId: 'user-1', deviceId: 'device-1' }
const status =
  (over: object = {}) =>
  async () =>
    ({
      unsentInAgentCheck: true,
      instances: ids.map((instanceId) => ({ provider: 'codex', instanceId })),
      ...over,
    }) as unknown as LocalRuntimeStatus
const counted = (files: number, commits = 0, noRemote = false) =>
  JSON.stringify({ unsent: { files, commits, noRemote } })
const read = (replies: string[], deps = { status: status() }) =>
  unsentOnComputer(box, 'team-1', 'admin-1', { ...deps, ask: async () => replies.shift() ?? '' })

test('adds up every agent, each asked on its own address', async () => {
  const asked: string[] = []
  const answer = await unsentOnComputer(box, 'team-1', 'admin-1', {
    status: status(),
    ask: async (runtimeId, input) => {
      asked.push(`${runtimeId} ${input}`)

      return counted(2, 1)
    },
  })

  expect(answer).toEqual({ state: 'changed', files: 4, commits: 2, noRemote: false })
  expect(asked).toEqual(
    ids.map((id) => `local_user-1_device-1_codex_${id} {"action":"unsentInAgent"}`),
  )
})

test('is clean only when every agent answered so', async () => {
  expect(await read([counted(0), counted(0)])).toEqual({ state: 'clean' })
  expect(await read([counted(0), counted(0, 0, true)])).toMatchObject({ noRemote: true })
  for (const broken of ['{"error":"unsent_failed"}', 'not json'])
    expect(await read([counted(3), broken])).toEqual({ state: 'unknown', reason: 'failed' })
})

test('a computer asleep or not up to date is unknown, never clean', async () => {
  expect(await unsentOnComputer(box, 't', 'a', { status: async () => null })).toEqual({
    state: 'unknown',
    reason: 'offline',
  })
  for (const over of [{ unsentInAgentCheck: undefined }, { instances: undefined }])
    expect(await read([], { status: status(over) })).toEqual({
      state: 'unknown',
      reason: 'unsupported',
    })
})
