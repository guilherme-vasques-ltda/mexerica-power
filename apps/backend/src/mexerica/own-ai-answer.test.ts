import { expect, mock, test } from 'bun:test'

import { OpenAbRpcError } from '@/lib/claude-code-preview/acp-refusal-notice'

import { ENGINE } from './engine/report'
import { ownAiAnswer, ownAiAnswerLater } from './own-ai-answer'

import type { ToollessClient, ToollessQuestion } from './own-ai-answer'

const engine = {
  agentCapabilities: {
    _meta: {
      'dev.openab/permissionRelay': true,
      'dev.openab/sessionAuthority': 2,
      'dev.openab/credentialRefresh': true,
      'ai.mexerica/toollessTurn': 1,
    },
  },
}
const question: ToollessQuestion = {
  provider: ENGINE,
  endpoint: { url: 'ws://runtime.invalid/acp', authKey: 'fixture', provider: ENGINE },
  system: 'Write drafts.',
  text: 'Conversation',
  model: 'chosen',
  scope: { teamId: 'team', sessionId: 'bot' },
  maxChars: 20,
  timeoutMs: 1000,
  signal: new AbortController().signal,
}

const drafts: ToollessClient['prompt'] = (_id, _text, delta) => {
  delta(' ["a"] ')

  return Promise.resolve({ stopReason: 'end_turn' })
}

function fixture(initialized: Record<string, unknown>, prompt = drafts) {
  const client = {
    initialize: mock(() => Promise.resolve(initialized)),
    createSession: mock(() => Promise.resolve({ sessionId: 'apart' })),
    prompt: mock(prompt),
    closeSession: mock(() => Promise.resolve({})),
    cancel: mock(),
    close: mock(),
  }
  const connect = mock(() => Promise.resolve(client as unknown as ToollessClient))

  return { client, connect }
}

test('the text waits for the caller’s word, with the session already open, and may never go', async () => {
  const { client, connect } = fixture(engine)
  const ready = mock(() => {
    expect(client.createSession).toHaveBeenCalledTimes(1)
    expect(client.prompt).not.toHaveBeenCalled()

    return Promise.resolve(false)
  })

  expect(await ownAiAnswer({ ...question, ready }, connect)).toBeUndefined()
  expect(client.prompt).not.toHaveBeenCalled()
  expect(client.closeSession).toHaveBeenCalledTimes(1)
  ready.mockResolvedValue(true)
  expect(await ownAiAnswer({ ...question, ready }, connect)).toBe('["a"]')
})

test('a text that costs something is made only once the session may receive it', async () => {
  const { client, connect } = fixture(engine)
  const text = mock(() => {
    expect(client.createSession).toHaveBeenCalled()
    expect(client.prompt).not.toHaveBeenCalled()

    return Promise.resolve('Researched')
  })

  await ownAiAnswerLater({ ...question, text, ready: () => Promise.resolve(false) }, connect)
  await ownAiAnswerLater({ ...question, text }, fixture({ agentCapabilities: {} }).connect)
  expect(text).not.toHaveBeenCalled()
  expect(await ownAiAnswerLater({ ...question, text }, connect)).toBe('["a"]')
  expect(client.prompt.mock.calls[0]?.at(1)).toBe('Researched')
})

test('nothing is sent when it is cancelled or too late by the time the text is made', async () => {
  const cancelled = fixture(engine)
  const controller = new AbortController()
  const late = fixture(engine)

  await ownAiAnswerLater(
    {
      ...question,
      signal: controller.signal,
      text: () => {
        controller.abort()

        return Promise.resolve('Researched')
      },
    },
    cancelled.connect,
  )
  await ownAiAnswerLater(
    { ...question, timeoutMs: 5, text: () => Bun.sleep(20).then(() => 'Researched') },
    late.connect,
  )
  expect(cancelled.client.prompt).not.toHaveBeenCalled()
  expect(late.client.prompt).not.toHaveBeenCalled()
})

test('the AI built into Desktop gets the text alone: no tool, no credential', async () => {
  const { client, connect } = fixture(engine)

  expect(await ownAiAnswer(question, connect)).toBe('["a"]')
  const runtime = {
    provider: ENGINE as typeof ENGINE,
    env: { MEXERICA_TOOLLESS_TURN: '1', NUPHOS_TEAM_ID: 'team', NUPHOS_SESSION_ID: 'bot' },
    defaults: { model: 'chosen' },
  }

  expect(client.createSession).toHaveBeenCalledWith('/workspace', [], 'Write drafts.', runtime)
  expect(client.prompt.mock.calls[0]?.at(6)).toEqual({
    mcpServers: [],
    systemPrompt: 'Write drafts.',
    runtime,
  })
  expect(client.closeSession).toHaveBeenCalledWith('apart')
  expect(client.close).toHaveBeenCalled()
})

test('an older Desktop, which cannot prove it, never receives the text', async () => {
  const { 'ai.mexerica/toollessTurn': _, ...old } = engine.agentCapabilities._meta
  const { client, connect } = fixture({ agentCapabilities: { _meta: old } })

  expect(await ownAiAnswer(question, connect)).toBeUndefined()
  expect(client.createSession).not.toHaveBeenCalled()
  expect(client.close).toHaveBeenCalled()
})

test('an AI that has no such session is never even called', async () => {
  const { connect } = fixture(engine)

  expect(await ownAiAnswer({ ...question, provider: 'codex' }, connect)).toBeUndefined()
  expect(connect).not.toHaveBeenCalled()
})

test('an answer too long, cut short or too slow is no answer', async () => {
  const long = fixture(engine, (_id, _text, delta) => {
    delta('x'.repeat(21))

    return Promise.resolve({ stopReason: 'end_turn' })
  })
  const cut = fixture(engine, (_id, _text, delta) => {
    delta('["a"')

    return Promise.resolve({ stopReason: 'max_tokens' })
  })

  expect(await ownAiAnswer(question, long.connect)).toBeUndefined()
  expect(long.client.cancel).toHaveBeenCalledWith('apart')
  expect(await ownAiAnswer(question, cut.connect)).toBeUndefined()
  const slow = fixture(
    engine,
    () =>
      new Promise((_resolve, reject) => {
        slow.client.close.mockImplementation(() => reject(new Error('closed')))
      }),
  )

  await expect(ownAiAnswer({ ...question, timeoutMs: 10 }, slow.connect)).rejects.toThrow()
  expect(slow.client.cancel).toHaveBeenCalledWith('apart')
})

test('a native decision is never forwarded to an older chat-only Desktop', async () => {
  const old = fixture(engine)

  expect(await ownAiAnswer({ ...question, nativeDecision: true }, old.connect)).toBeUndefined()
  expect(old.client.createSession).not.toHaveBeenCalled()
  const current = fixture({
    agentCapabilities: {
      _meta: { ...engine.agentCapabilities._meta, 'ai.mexerica/replyDecision': 1 },
    },
  })

  await ownAiAnswer({ ...question, nativeDecision: true }, current.connect)
  expect(current.client.createSession).toHaveBeenCalledWith('/workspace', [], question.system, {
    provider: ENGINE,
    env: {
      MEXERICA_TOOLLESS_TURN: '1',
      NUPHOS_TEAM_ID: 'team',
      NUPHOS_SESSION_ID: 'bot',
      MEXERICA_REPLY_DECISION: 'chosen',
    },
  })
})

test('on Pi, a Mexerica AI route is asked by the server itself, paid by the person', async () => {
  const { connect } = fixture(engine)
  const complete = mock((..._args: unknown[]) => Promise.resolve(' Done '))
  const onPi = { ...question, provider: 'pi' as const, model: 'mexerica-ai/fast' }
  const ask = (more: object) => ownAiAnswerLater({ ...onPi, ...more }, connect, complete)

  expect(await ask({ payerUserId: 'person' })).toBe('Done')
  expect(complete.mock.calls[0]?.[0]).toEqual({ userId: 'person', teamId: 'team' })
  expect(complete.mock.calls[0]?.[4]).toMatchObject({ routeId: 'fast' })
  expect(await ask({})).toBeUndefined()
  expect(await ask({ payerUserId: 'person', ready: async () => false })).toBeUndefined()
  expect(complete).toHaveBeenCalledTimes(1)
  expect(connect).not.toHaveBeenCalled()
})

test('a Pi with no key of its own answers through Mexerica AI, and only when no model was chosen', async () => {
  const pi = {
    agentInfo: { name: 'pi-acp', version: 'pi-acp@0.0.34+mexerica-toolless-turn.1' },
    agentCapabilities: {
      _meta: {
        ...engine.agentCapabilities._meta,
        'dev.openab/adapterVersion': 'pi-acp@0.0.34+mexerica-toolless-turn.1',
      },
    },
  }
  const { client, connect } = fixture(pi)
  const complete = mock((..._args: unknown[]) => Promise.resolve('Two things'))
  const asked = {
    ...question,
    provider: 'pi' as const,
    model: undefined,
    scope: { teamId: 'team', sessionId: '' },
    payerUserId: 'owner',
  }

  expect(await ownAiAnswerLater(asked, connect, complete, () => Promise.resolve(true))).toBe(
    'Two things',
  )
  expect(complete.mock.calls[0]?.at(4)).toMatchObject({ routeId: undefined })
  expect(complete.mock.calls[0]?.at(2)).toBe('Conversation')
  expect(connect).not.toHaveBeenCalled()

  // A refused key is the person's to fix: nothing is spent on Mexerica AI in its place.
  client.prompt.mockRejectedValue(new OpenAbRpcError('Authentication required', -32000))
  for (const [model, keyless] of [
    [undefined, false],
    ['key-work/gpt', true],
  ] as const)
    await expect(
      ownAiAnswerLater({ ...asked, model }, connect, complete, () => Promise.resolve(keyless)),
    ).rejects.toThrow('Authentication required')
  expect(complete).toHaveBeenCalledTimes(1)
})
