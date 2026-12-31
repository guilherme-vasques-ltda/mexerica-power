// The hooks in a real chat turn.
import { expect, test } from 'bun:test'

import { OpenAbRpcError } from '@/lib/claude-code-preview/openab-acp-errors'
import { AppError } from '@/lib/errors'
import { IDLE_COMPACTION_SOURCE } from '@/mexerica/idle-compaction/policy'

import { agent, report, turn, useTurnDoubles } from './testing/turn-harness'

import type { Run } from './testing/turn-harness'
import type { PreviewChatTurnArgs } from '@/routes/agent/chat-preview-run'

useTurnDoubles()

test('records what the connection reported, and still hands the usage on', async () => {
  agent.usage = [report('model-large-1', 'model-small-1')]

  expect(await turn()).toHaveLength(1)
  expect(agent.written).toMatchObject([
    {
      ended: 'normal',
      runtimeId: 'r1',
      runtimeLabel: 'Codex',
      models: ['model-large-1', 'model-small-1'],
      modelSource: 'configured',
    },
  ])
})

test("a model the provider's response named is kept as responded", async () => {
  const call = {
    id: '0b54a3f2-7c1d-4f0e-9a65-1d2c3b4a5f60',
    route: 'google-generate-content',
    modelId: 'gemini-large-2',
    dispatchedAt: 1,
    outcome: 'completed',
    inputTokens: 3,
  }

  agent.usage = [{ usage: { modelCalls: [call] } }]
  await turn()

  expect(agent.written).toMatchObject([{ models: ['gemini-large-2'], modelSource: 'responded' }])
})

test('a connection that reports no model is recorded as such', async () => {
  await turn()

  expect(agent.written).toMatchObject([{ ended: 'normal', models: null }])
})

test('a cancelled or cut turn is interrupted', async () => {
  agent.stopReason = 'cancelled'
  await turn()
  agent.stopReason = 'max_tokens'
  await turn()

  expect(agent.written.map(({ ended }) => ended)).toEqual(['interrupted', 'interrupted'])
})

test('a turn that fails, as with a disconnected provider, is recorded as failed', async () => {
  agent.failure = new Error('provider disconnected')
  await turn()

  expect(agent.written).toMatchObject([{ ended: 'failed', models: null }])
})

test('a compaction is not the work of the turn', async () => {
  await turn({ turnSource: IDLE_COMPACTION_SOURCE })

  expect(agent.written).toEqual([])
})

test('a typed /compact does not replace the record of the turn before it', async () => {
  agent.text = '/compact'
  await turn()

  expect(agent.written).toEqual([])
})

const refusals = {
  'a computer that is offline': new AppError(409, 'runtime_offline', 'The computer is offline.'),
  'a computer not accepting messages': new AppError(
    409,
    'runtime_not_accepting_message',
    'Responding…',
  ),
  'an agent out of usage': new OpenAbRpcError(
    "**Internal Error** (code: -32603)\nInternal error: You've hit your weekly limit · resets 4pm (UTC)",
    -32603,
  ),
}

for (const [name, refusal] of Object.entries(refusals))
  test(`a send that will be sent again records nothing: ${name}`, async () => {
    agent.failure = refusal
    await turn({ clientResendsRefusal: true, waitsOutUsage: true })

    expect(agent.written).toEqual([])
  })

const held = () =>
  ({
    queued: {
      id: 'm',
      computerWait: { waitId: 'wait', expiresAt: new Date(Date.now() + 60_000).toISOString() },
    },
    direct: true,
  }) as unknown as Partial<PreviewChatTurnArgs>

test('a held send no computer accepted records nothing', async () => {
  agent.during = (args) => args.authorizeComputerWait!()
  agent.failure = new Error('the computer went away')
  await turn(held())

  expect(agent.written).toEqual([])
})

test('a send that never reached the agent records nothing', async () => {
  agent.stopReason = 'cancelled'
  agent.unsent = true
  await turn()

  expect(agent.written).toEqual([])
})

test('a stopped turn is recorded as interrupted from the stop path', async () => {
  let run: Run

  agent.stopReason = 'cancelled'
  agent.during = () => run.abortController.abort()
  await turn({}, (value) => {
    run = value
  })

  expect(agent.written).toMatchObject([{ ended: 'interrupted' }])
})

test('a stopped held send its computer had accepted is recorded as interrupted', async () => {
  let run: Run

  agent.stopReason = 'cancelled'
  agent.during = async (args) => {
    await args.authorizeComputerWait!()
    args.onPromptAccepted!()
    run.abortController.abort()
  }
  await turn(held(), (value) => {
    run = value
  })

  expect(agent.written).toMatchObject([{ ended: 'interrupted' }])
})

test('a turn on another runtime than the conversation does not borrow its computer', async () => {
  await turn({
    endpoint: { url: 'ws://runtime.invalid/acp', authKey: 'k', provider: 'codex', runtimeId: 'r2' },
  })

  expect(agent.written[0]).toMatchObject({ runtimeId: 'r2' })
  expect(agent.written[0]).not.toHaveProperty('runtimeLabel')
})
