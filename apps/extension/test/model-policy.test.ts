import { describe, expect, test } from 'bun:test'

import { checkConversation, checkNewChat, REFUSED_CALL } from '../src/mexerica/model-check'
import { MexericaApiError } from '../src/api/mexerica-client'
import { modelAllowed } from '../../../packages/model-policy/src/model-policy'

import type { SessionConfigState } from '../src/api/mexerica-client'

const REFUSED = [
  'opencode/big-pickle',
  'opencode/big-pickle/high',
  'opencode/crux-alpha-free',
  'opencode/tidepool-alpha-free',
  'opencode/iceman-free',
  'opencode/flint-v1.1-free',
  'opencode/nemotron-3.5-lightning-free',
  'opencode/nemotron-3.5-super-vl-free',
  // Not used for training, but kept for 30 days.
  'opencode/muse-ember-1.1-free',
  // Nobody has read the terms of these.
  'opencode/brand-new-free',
  'opencode/some-stealth-model',
  'opencode/grok-code',
  'opencode-go/beam-contributor',
  'opencode-go/muse-spark-1.3-contributor',
  'opencode-zen:x-preview-f-free',
  'x-preview-f-free',
  'openrouter/nvidia/nemotron-3-super:free',
  'openrouter/free',
  'openrouter/stealth/tinsel-alpha',
  'vercel/stealth/glyph-cluster',
  'nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b',
]
const ALLOWED = [
  'opencode/deepseek-v4.1-flash-free',
  'opencode/hy4-flash-free',
  'opencode/claude-opus-5-6',
  'opencode/gpt-5-nano',
  'opencode/nemotron-3.5-super-vl',
  'opencode-go/kimi-k3',
  'openrouter/deepseek/deepseek-v4.1-flash',
  'openrouter/nvidia/nemotron-3-super',
  'anthropic/claude-sonnet-5-6',
  'google/gemini-4-argon',
  'ollama/llama3',
  'mexerica/model-of-the-team',
  'opus',
]

describe('which models may answer the extension', () => {
  test.each(REFUSED)('%s is refused', (model) => expect(modelAllowed(model)).toBe(false))
  test.each(ALLOWED)('%s is allowed', (model) => expect(modelAllowed(model)).toBe(true))

  test('what the Agent reads fits in what the server keeps', () => {
    for (const text of Object.values(REFUSED_CALL)) expect(text.length).toBeLessThanOrEqual(500)
  })
})

const config = (current: string, list: string[] = [current]): SessionConfigState => ({
  status: 'ready',
  options: list.length
    ? [
        {
          id: 'model',
          name: 'Model',
          kind: 'model',
          currentValue: current,
          options: list.map((value) => ({ value, name: value })),
        },
      ]
    : [],
})
const FREE = 'opencode/big-pickle'
const PAID = 'anthropic/claude-opus-5-6'

function server(given: {
  agent?: string
  runtimeId?: string
  chat?: SessionConfigState
  runtimes?: { id: string; provider?: string; online?: boolean; config?: SessionConfigState }[]
}) {
  const runtimes = given.runtimes ?? []

  return {
    getConversation: async () => ({
      messages: [],
      runtimeId: given.runtimeId,
      agentRuntime: given.agent,
    }),
    getConversationModelConfig: async () => {
      if (!given.chat) throw new Error('offline')

      return given.chat
    },
    getRuntimeModelConfig: async (_team: string, id: string) => {
      const found = runtimes.find((rt) => rt.id === id)?.config

      if (!found) throw new Error('offline')

      return found
    },
    listRuntimes: async () => runtimes,
  } as unknown as Parameters<typeof checkConversation>[0]
}
const conversation = (given: Parameters<typeof server>[0]) =>
  checkConversation(server(given), 't1', 's1')

describe('the model of a conversation', () => {
  test('an agent that runs only its own models is not asked for one', async () => {
    expect(await conversation({ agent: 'claude-code', runtimeId: 'r' })).toBe('allowed')
    expect(await conversation({ agent: 'codex', runtimeId: 'r' })).toBe('allowed')
  })

  test('the model it runs decides', async () => {
    const chat = (model: string) =>
      conversation({ agent: 'opencode', runtimeId: 'r', chat: config(model) })

    expect(await chat(FREE)).toBe('refused')
    expect(await chat(PAID)).toBe('allowed')
  })

  test('with none chosen, the default of its agent decides', async () => {
    const chat = (own: SessionConfigState) =>
      conversation({
        agent: 'opencode',
        runtimeId: 'r',
        chat: config('', [FREE, PAID]),
        runtimes: [{ id: 'r', provider: 'opencode', config: own }],
      })

    expect(await chat(config(PAID, [FREE, PAID]))).toBe('allowed')
    expect(await chat(config(FREE, [FREE, PAID]))).toBe('refused')
    expect(await chat(config('', [FREE, PAID]))).toBe('unknown')
    expect(await chat(config('default', [FREE, PAID]))).toBe('unknown')
    expect(await chat(config('', [PAID]))).toBe('allowed')
    expect(await chat(config('', []))).toBe('unknown')
  })

  test('a server that does not answer allows nothing', async () => {
    expect(await conversation({ agent: 'opencode', runtimeId: 'r' })).toBe('unknown')
    expect(await conversation({ agent: 'an-agent-of-tomorrow', runtimeId: 'r' })).toBe('unknown')
  })

  test('one the server never kept is still to begin, only for the panel', async () => {
    const missing = {
      ...server({ runtimes: [{ id: 'c', provider: 'claude-code' }] }),
      getConversation: async () => {
        throw new MexericaApiError(404, 'Conversation not found')
      },
    }

    expect(await checkConversation(missing, 't1', 's1', true)).toBe('allowed')
    expect(await checkConversation(missing, 't1', 's1')).toBe('unknown')
  })

  test('one with no agent yet needs every agent allowed', async () => {
    const claude = { id: 'c', provider: 'claude-code' }
    const open = { id: 'o', provider: 'opencode', config: config(FREE) }

    expect(await conversation({ runtimes: [claude] })).toBe('allowed')
    expect(await conversation({ runtimes: [claude, open] })).toBe('refused')
  })
})

describe('a new chat', () => {
  const claude = { id: 'c', provider: 'claude-code', online: true }
  const open = (own: SessionConfigState) => ({
    id: 'o',
    provider: 'opencode',
    online: true,
    config: own,
  })
  const start = (
    runtimes: Parameters<typeof server>[0]['runtimes'],
    picked: Parameters<typeof checkNewChat>[2] = {},
  ) => checkNewChat(server({ runtimes }), 't1', picked)

  test('the server goes on choosing the agent while every one is allowed', async () => {
    expect(await start([open(config(PAID)), claude])).toEqual({ verdict: 'allowed' })
  })

  test('it starts on an allowed agent when another one is not', async () => {
    expect(await start([open(config(FREE)), claude])).toEqual({
      verdict: 'allowed',
      runtimeId: 'c',
    })
    expect(await start([open(config(FREE)), { ...claude, online: false }])).toEqual({
      verdict: 'refused',
    })
  })

  test('the model picked goes with the agent that lists it', async () => {
    const runtimes = [open(config(FREE, [FREE, PAID])), claude]

    expect(await start(runtimes, { model: PAID })).toEqual({ verdict: 'allowed', runtimeId: 'o' })
    expect(await start(runtimes, { model: FREE })).toMatchObject({ verdict: 'refused' })
    expect(await start(runtimes, { runtimeId: 'o' })).toMatchObject({ verdict: 'refused' })
    expect(await start(runtimes, { runtimeId: 'gone' })).toEqual({ verdict: 'unknown' })
  })
})
