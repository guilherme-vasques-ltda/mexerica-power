import { describe, expect, test } from 'bun:test'

import { controlSessionConfig } from '@/lib/claude-code-preview/session-config'
import { serializeConversationDoc } from '@/routes/agent/conversation-doc'

import { compareModels } from './compare'
import { reportedModels } from './reported'
import { workExecutionOf } from './view'

import type { SessionConfigOption } from '@/lib/claude-code-preview/session-config-options'

const tokens = { token_count: { inputTokens: 3, outputTokens: 1, totalTokens: 4 } }
const quota = (...models: string[]) => ({
  model_usage: models.map((model) => ({ model, ...tokens })),
})
const picker = [
  {
    id: 'model',
    name: 'Model',
    kind: 'model',
    currentValue: 'opus',
    options: [{ value: 'opus', name: 'Opus 5.5' }],
  },
] as SessionConfigOption[]

describe('models a connection reported', () => {
  test('one, several and none, all from quota and so only configured', () => {
    expect(reportedModels({}, quota('claude-opus-5-5'))).toEqual({
      models: ['claude-opus-5-5'],
      source: 'configured',
    })
    expect(reportedModels({}, quota('claude-opus-5-5', 'claude-haiku-5')).models).toEqual([
      'claude-opus-5-5',
      'claude-haiku-5',
    ])
    expect(reportedModels({ inputTokens: 5, outputTokens: 2 }, undefined).models).toEqual([])
    expect(
      reportedModels({}, { model_usage: [{ model: 'x', token_count: { totalTokens: 0 } }] }).models,
    ).toEqual([])
  })

  test("the engine's calls respond only on a route that reads the provider's answer", () => {
    const call = {
      id: '0b54a3f2-7c1d-4f0e-9a65-1d2c3b4a5f60',
      route: 'openai-responses',
      modelId: 'vendor-large-2',
      dispatchedAt: 1,
      outcome: 'completed',
      inputTokens: 3,
    }

    const gemini = { ...call, route: 'google-generate-content', modelId: 'gemini-large-2' }

    expect(reportedModels({ modelCalls: [call] }, undefined)).toEqual({
      models: ['vendor-large-2'],
      source: 'configured',
    })
    expect(reportedModels({ modelCalls: [gemini] }, undefined).source).toBe('responded')
    expect(reportedModels({ modelCalls: [gemini, call] }, undefined).source).toBe('configured')
  })

  test('one call that named no model leaves the whole turn unconfirmed', () => {
    const answered = {
      id: '0b54a3f2-7c1d-4f0e-9a65-1d2c3b4a5f60',
      route: 'google-generate-content',
      modelId: 'gemini-large-2',
      dispatchedAt: 1,
      outcome: 'completed',
      inputTokens: 3,
    }
    const { modelId: _, ...rest } = answered
    const unnamed = { ...rest, id: '1c65b4a3-8d2e-4a1f-8b76-2e3d4c5b6a71' }

    expect(reportedModels({ modelCalls: [answered, unnamed] }, undefined)).toEqual({
      models: ['gemini-large-2'],
      source: 'configured',
      unconfirmed: true,
    })
  })
})

describe('asked against reported', () => {
  test('an alias is read through the picker', () => {
    expect(compareModels('opus', ['claude-opus-5-5'], picker)).toBe('same')
    expect(compareModels('opus', ['claude-sonnet-5-5'], picker)).toBe('different')
  })

  test('a dated or long-context name is the same model', () => {
    expect(compareModels('claude-opus-5-5[1m]', ['claude-opus-5-5-20261001'])).toBe('same')
    expect(compareModels('claude-opus-5-5', ['claude-opus-5-5', 'claude-haiku-5'])).toBe('same')
  })

  test('a release date, -latest and the provider are not another model', () => {
    for (const [asked, reported] of [
      ['gpt-5', 'gpt-5-2025-08-07'],
      ['claude-opus-5-latest', 'claude-opus-5-20261001'],
      ['claude-opus-5-5-20261001', 'claude-opus-5-5'],
      ['anthropic/claude-opus-5-5', 'claude-opus-5-5-20261001'],
      ['claude-opus-5-5', 'anthropic/claude-opus-5-5'],
      ['provider/large-2', 'large-2'],
    ])
      expect(compareModels(asked!, [reported!])).toBe('same')
  })

  test('two releases, or a name that moves, cannot be told apart', () => {
    expect(compareModels('gpt-5-2025-08-07', ['gpt-5-2025-12-01'])).toBe('unknown')
    expect(compareModels('claude-opus-5-latest', ['claude-opus-5-5'])).toBe('unknown')
  })

  test('a version written with a dot is the same name', () => {
    expect(compareModels('claude-opus-5.5', ['claude-opus-5-5'])).toBe('same')
    expect(compareModels('claude-opus-5-5', ['claude-opus-5.5'])).toBe('same')
  })

  test('a revision suffix or a Bedrock name cannot be told apart', () => {
    expect(compareModels('gemini-4-pro', ['gemini-4-pro-002'])).toBe('unknown')
    expect(compareModels('claude-opus-5-5', ['anthropic.claude-opus-5-5-v1:0'])).toBe('unknown')
    expect(compareModels('us.anthropic.claude-opus-5-5-20261001-v1:0', ['claude-opus-5-5'])).toBe(
      'unknown',
    )
  })

  test('says it cannot compare instead of guessing a difference', () => {
    expect(compareModels('opus', ['claude-opus-5-5'])).toBe('unknown')
    expect(compareModels('auto', ['vendor-large-2'])).toBe('unknown')
  })
})

test('a choice not on offer is refused with a message and the previous one stays', async () => {
  const written: string[] = []
  const client = {
    getSessionConfigOptions: async () => ({
      configOptions: [
        {
          id: 'model',
          name: 'Model',
          type: 'select',
          category: 'model',
          currentValue: 'large',
          options: [{ value: 'large', name: 'Large' }],
        },
      ],
    }),
    setSessionConfigOption: async (_session: string, _id: string, value: string) => {
      written.push(value)

      return { configOptions: [] }
    },
  }

  await expect(
    controlSessionConfig(client as never, 's', { configId: 'model', value: 'gone' }),
  ).rejects.toThrow('This model setting is no longer available')
  expect(written).toEqual([])
  expect((await controlSessionConfig(client as never, 's')).options[0]?.currentValue).toBe('large')
})

describe('what a reader gets', () => {
  const at = new Date('2026-05-01T10:00:00Z')
  const doc = {
    sessionId: 's',
    userId: 'owner',
    runtimeLabel: 'Claude Code in Mac',
    mexericaWorkRequest: {
      at,
      agentChosen: true,
      runtimeId: 'local-secret-device',
      runtimeLabel: 'Claude Code in Mac',
      model: { value: 'opus', source: 'chosen', applied: true },
    },
    mexericaLastTurn: {
      startedAt: at,
      at,
      ended: 'failed',
      runtimeId: 'local-secret-device',
      models: null,
    },
  }

  test('a small closed object, without runtime ids or the stored fields', () => {
    const row = serializeConversationDoc(doc, undefined, 'participant')

    expect(row.workExecution).toEqual({
      asked: {
        at: at.toISOString(),
        agentChosen: true,
        runtimeLabel: 'Claude Code in Mac',
        model: { value: 'opus', source: 'chosen', applied: true },
      },
      lastTurn: { at: at.toISOString(), ended: 'failed', models: null },
    })
    expect(JSON.stringify(row)).not.toContain('secret-device')
    expect(row).not.toHaveProperty('mexericaWorkRequest')
    expect(row).not.toHaveProperty('mexericaLastTurn')
  })

  test('a conversation with neither record has no field, as an old server sends none', () => {
    expect(serializeConversationDoc({ sessionId: 's' })).not.toHaveProperty('workExecution')
    expect(workExecutionOf(undefined, undefined)).toBeUndefined()
  })
})
