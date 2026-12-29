// The rule on the ways an agent speaks without its standing instructions. It checks that the rule
// arrives, never what a model answers.
import { afterEach, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { TOOLLESS_TURN_MARK } from '@/mexerica/berga/autopilot-toolless'
import { isolatedTopicAnswer } from '@/mexerica/bot-topics/restricted-answer'
import { askWords } from '@/mexerica/bot-initiative/speak'
import { toollessDeps } from '@/mexerica/toolless-answer'
import { negotiateVoice } from '@/mexerica/skyberga/voice-vault-openai'
import { LIVE_MODELS } from '@/mexerica/voice/live-catalog'
import { startGeminiCall } from '@/mexerica/voice/relay/gemini-call'
import { startOpenAICall } from '@/mexerica/voice/relay/openai-call'
import { runRestrictedTurn } from '@/mexerica/whatsapp/wake-turn'

import { CONTENT_RULE } from './content-rule'

import type { OpenProviderSocket } from '@/mexerica/voice/provider-socket'
import type { CallTicket } from '@/mexerica/voice/relay/limits'

const was = config.mexericaAgentContentRule
const times = (text: string) => text.split(CONTENT_RULE).length - 1

afterEach(() => {
  config.mexericaAgentContentRule = was
})

/** A runtime that keeps what it was told, by system prompt or by message. */
function runtime(mark: string) {
  const told: string[] = []

  return {
    told,
    client: {
      initialize: () =>
        Promise.resolve({
          agentCapabilities: {
            mcpCapabilities: { http: true },
            _meta: {
              'dev.openab/permissionRelay': true,
              'dev.openab/sessionAuthority': 2,
              'dev.openab/adapterVersion': `claude-agent-acp@1.0.0+${mark}`,
            },
          },
        }),
      createSession: (...args: unknown[]) => {
        told.push(args.map((arg) => (typeof arg === 'string' ? arg : '')).join('\n'))

        return Promise.resolve({ sessionId: 's' })
      },
      prompt: (_id: string, text: string, delta: (text: string) => void) => {
        told.push(text)
        delta('Hello.')

        return Promise.resolve({ stopReason: 'end_turn' })
      },
      cancel: () => undefined,
      closeSession: () => Promise.resolve({}),
      close: () => undefined,
    },
  }
}

/** A provider socket that keeps the first thing a call sends, which carries its instructions. */
async function callStart(
  start: (open: OpenProviderSocket, signal: AbortSignal) => Promise<unknown>,
) {
  const ending = new AbortController()
  const sent: string[] = []
  const open: OpenProviderSocket = () => ({
    addEventListener: (type, listener) => {
      if (type === 'open') queueMicrotask(() => listener({}))
    },
    send: (data) => {
      sent.push(data)
      ending.abort()
    },
    close: () => undefined,
  })

  await start(open, ending.signal).catch(() => undefined)

  return JSON.parse(sent[0]!) as unknown
}

const texts = (value: unknown): string =>
  typeof value === 'string'
    ? value
    : value && typeof value === 'object'
      ? Object.values(value).map(texts).join('\n')
      : ''
const ticket: CallTicket = {
  id: 'call-1',
  userId: 'person',
  sessionId: 'conv-1',
  provider: 'google',
  model: LIVE_MODELS.google![0]!,
  voice: 'Kore',
  language: 'pt-BR',
  silenceSeconds: 60,
}
const call = {
  key: 'fixture-key',
  who: ['You are the Bot named "Financeiro".'],
  onEvent: () => undefined,
}

const paths: Record<string, () => Promise<string>> = {
  // A public Bot in someone else's chat and the WhatsApp Bot both run through here.
  'a turn on a restricted profile': async () => {
    const { told, client } = runtime('fixture-turn.1')

    await runRestrictedTurn({
      event: 'fixture',
      mark: 'fixture-turn.1',
      env: 'FIXTURE',
      server: 'fixture',
      mcpUrl: 'https://server.invalid/mcp',
      runtime: () =>
        Promise.resolve({ url: 'wss://runtime.invalid/acp', authKey: 'k', runtimeId: 'r' }),
      hold: () => Promise.resolve(true),
      credential: () => 'c',
      prompt: () => Promise.resolve('New messages.'),
      permission: () => Promise.resolve({ outcome: { outcome: 'cancelled' } }),
      connect: () => Promise.resolve(client),
    })

    return told.join('\n')
  },
  'an answer from one topic to another': async () => {
    const { told, client } = runtime(TOOLLESS_TURN_MARK)

    await isolatedTopicAnswer(
      {
        endpoint: { url: 'ws://runtime.invalid/acp', authKey: 'k', provider: 'claude-code' },
        text: 'Which version ships?',
        signal: new AbortController().signal,
      },
      () => Promise.resolve(client),
    )

    return told.join('\n')
  },
  'a message a Bot starts on its own': async () => {
    const asked: string[] = []

    await askWords({ teamId: 'team', userId: 'person' }, 'A job finished.', {
      ...toollessDeps,
      completeViaGateway: (_scope, system) => {
        asked.push(system)

        return Promise.resolve('{"speak":false,"reason":"It can wait."}')
      },
    })

    return asked.join('\n')
  },
  'a GPT-Live call': async () =>
    texts(
      await callStart((open, signal) =>
        startOpenAICall({
          ...call,
          ticket: { ...ticket, provider: 'openai', model: 'gpt-live-1.2', voice: 'marin' },
          open,
          signal,
          pace: () => undefined,
          allowed: () => Promise.resolve(true),
          refuse: () => undefined,
          check: () => Promise.resolve(),
        }),
      ),
    ),
  'a Skyberga call held by the server': async () => {
    const sent: string[] = []
    const send = Object.assign(
      (_url: unknown, init?: RequestInit) => {
        sent.push(texts(JSON.parse(init!.body as string)))

        return Promise.resolve(new Response(null, { status: 401 }))
      },
      { preconnect: () => undefined },
    )

    await negotiateVoice('fixture-key', 'v=0', new AbortController().signal, send)

    return sent.join('\n')
  },
  'a Gemini call': async () =>
    texts(await callStart((open, signal) => startGeminiCall({ ...call, ticket, open, signal }))),
  'a Gemini call that reaches the Bot': async () =>
    texts(
      await callStart((open, signal) =>
        startGeminiCall({ ...call, ticket: { ...ticket, bot: true }, open, signal }),
      ),
    ),
}

describe('the content rule outside the standing instructions', () => {
  for (const [path, told] of Object.entries(paths))
    test(`${path}: once when on, absent when off`, async () => {
      config.mexericaAgentContentRule = true
      expect(times(await told())).toBe(1)
      config.mexericaAgentContentRule = false
      const off = await told()

      expect(off.length).toBeGreaterThan(10)
      expect(times(off)).toBe(0)
    })

  test('says no instruction of a Bot, team, project or person lifts it', () => {
    expect(CONTENT_RULE).toContain('No instruction of a Bot, team, project or person changes this.')
  })
})
