import { expect, mock, test } from 'bun:test'

import { AppError } from '@/lib/errors'

import { compactionTargets, compactSession } from './service'

import type { CompactionEvidence } from './outcome'
import type { ManualCompactionDeps } from './service'
import type { AgentConversation } from '@/lib/agent/db'
import type { TriggerRunParams } from '@/lib/agent/turn-runner'

const conversation = (over: Partial<AgentConversation> = {}) =>
  ({
    sessionId: 'bot',
    userId: 'owner',
    teamId: 'team',
    title: 'Bot',
    firstMessage: 'hi',
    agentRuntime: 'codex',
    claudeCodePreview: { openabSessionId: 'inner', runtimeUrl: 'ws://runtime.invalid/acp' },
    ...over,
  }) as AgentConversation

function setup(
  over: Partial<AgentConversation> = {},
  state: Record<string, unknown> = {},
  evidence: CompactionEvidence | null = {
    text: '',
    step: { status: 'completed', detail: '' },
  },
) {
  const target = conversation(over)
  const release = mock(() => {})
  const runs: TriggerRunParams[] = []
  const renew = mock(async () => true)
  const deps: ManualCompactionDeps = {
    read: async () => target,
    waiting: async () => false,
    active: async () => false,
    claim: async () => release,
    probe: async () => ({
      state: 'idle',
      schemaVersion: 2,
      actions: { send: true, cancel: false, steer: false },
      commands: [{ name: 'compact', description: '' }],
      ...state,
    }),
    run: async (params) => {
      runs.push(params)
      if (evidence) params.onManualCompaction?.(evidence)

      return { status: 'completed' }
    },
    renew,
    token: () => 'token',
  }

  return { target, deps, runs, renew, release }
}

test('sends only the native command to the exact session, and confirms it', async () => {
  const { target, deps, runs, release } = setup()

  expect(await compactSession(target, deps)).toBe('compacted')
  expect(runs).toHaveLength(1)
  expect(runs[0]).toMatchObject({ sessionId: 'bot', userId: 'owner', teamId: 'team' })
  expect(runs[0]!.messages.map(({ parts }) => parts)).toEqual([
    [{ type: 'text', text: '/compact' }],
  ])
  expect(release).toHaveBeenCalledTimes(1)
})

test('Hermes gets its own name for it', async () => {
  const { target, deps, runs } = setup(
    { agentRuntime: 'hermes' },
    { commands: [{ name: 'compress', description: '' }] },
  )

  await compactSession(target, deps)
  expect(runs[0]!.messages[0]!.parts).toEqual([{ type: 'text', text: '/compress' }])
})

test('an ending with no evidence is not a success', async () => {
  expect(await compactSession(...pair(setup({}, {}, null)))).toBe('failed')
  expect(await compactSession(...pair(setup({}, {}, { text: 'ok' })))).toBe('unconfirmed')
})

const pair = ({ target, deps }: ReturnType<typeof setup>) => [target, deps] as const

test('a busy session is left alone', async () => {
  for (const change of [
    { active: async () => true },
    { waiting: async () => true },
    { claim: async () => null },
  ]) {
    const { target, deps, runs } = setup()

    expect(await compactSession(target, { ...deps, ...change })).toBe('busy')
    expect(runs).toHaveLength(0)
  }
  const working = setup({}, { state: 'active' })

  expect(await compactSession(working.target, working.deps)).toBe('busy')
  expect(working.runs).toHaveLength(0)
  expect(working.release).toHaveBeenCalledTimes(1)
})

test('an agent out of reach is offline, and nothing is sent', async () => {
  const { target, deps, runs } = setup()

  expect(
    await compactSession(target, { ...deps, probe: async () => ({ state: 'disconnected' }) }),
  ).toBe('offline')
  expect(
    await compactSession(target, {
      ...deps,
      probe: async () => {
        throw new AppError(409, 'runtime_offline', 'off')
      },
    }),
  ).toBe('offline')
  expect(runs).toHaveLength(0)
})

test('a conversation with no session has nothing to compact', async () => {
  const { target, deps, runs } = setup({ claudeCodePreview: undefined })

  expect(await compactSession(target, deps)).toBe('nothing')
  expect(runs).toHaveLength(0)
})

test('an agent with no compaction renews a long session and never gets the text', async () => {
  const long = { model: 'm', usedTokens: 90_000, limitTokens: 200_000 }
  const cursor = setup({ agentRuntime: 'cursor' }, { commands: [], contextUsage: long })

  expect(await compactSession(cursor.target, cursor.deps)).toBe('renewed')
  expect(cursor.renew).toHaveBeenCalledTimes(1)
  expect(cursor.runs).toHaveLength(0)

  const short = setup(
    { agentRuntime: 'cursor' },
    { commands: [], contextUsage: { ...long, usedTokens: 9_000 } },
  )

  expect(await compactSession(short.target, short.deps)).toBe('nothing')
  expect(short.renew).not.toHaveBeenCalled()

  const working = setup(
    { agentRuntime: 'cursor' },
    { commands: [], contextUsage: long, asyncTasks: { a: { id: 'a', state: 'running' } } },
  )

  expect(await compactSession(working.target, working.deps)).toBe('busy')
  expect(working.renew).not.toHaveBeenCalled()
})

test('an agent error is a failure, except when it says there is nothing to compact', async () => {
  const { target, deps, release } = setup()
  const failing = (message: string) => ({
    ...deps,
    run: async () => {
      throw new Error(message)
    },
  })

  expect(await compactSession(target, failing('boom'))).toBe('failed')
  expect(await compactSession(target, failing('Nothing to compact (session too small)'))).toBe(
    'nothing',
  )
  expect(release).toHaveBeenCalledTimes(2)
})

test('a job is its own session, for its owner only', async () => {
  const job = conversation()

  expect(await compactionTargets(job, 'owner')).toEqual([job])
  await expect(compactionTargets(job, 'guest')).rejects.toMatchObject({
    code: 'compaction_not_owner',
  })
  await expect(compactionTargets(conversation({ kind: 'channel' }), 'owner')).rejects.toMatchObject(
    { code: 'compaction_no_session' },
  )
})
