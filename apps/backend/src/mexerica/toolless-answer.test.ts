import { expect, mock, test } from 'bun:test'

import { ENGINE } from './engine/report'
import { toollessAnswer } from './toolless-answer'

import type { ToollessClient, ToollessQuestion } from './toolless-answer'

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

function fixture(initialized: Record<string, unknown>, prompt?: ToollessClient['prompt']) {
  const client = {
    initialize: mock(() => Promise.resolve(initialized)),
    createSession: mock(() => Promise.resolve({ sessionId: 'apart' })),
    prompt: mock<ToollessClient['prompt']>(
      prompt ??
        ((_id, _text, delta) => {
          delta(' ["a"] ')

          return Promise.resolve({ stopReason: 'end_turn' })
        }),
    ),
    closeSession: mock(() => Promise.resolve({})),
    cancel: mock(),
    close: mock(),
  }
  const connect = mock(() => Promise.resolve(client as unknown as ToollessClient))

  return { client, connect }
}

test('the AI built into Desktop gets the text alone: no tool, no credential', async () => {
  const { client, connect } = fixture(engine)

  expect(await toollessAnswer(question, connect)).toBe('["a"]')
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

  expect(await toollessAnswer(question, connect)).toBeUndefined()
  expect(client.createSession).not.toHaveBeenCalled()
  expect(client.close).toHaveBeenCalled()
})

test('an AI that has no such session is never even called', async () => {
  const { connect } = fixture(engine)

  expect(await toollessAnswer({ ...question, provider: 'codex' }, connect)).toBeUndefined()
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

  expect(await toollessAnswer(question, long.connect)).toBeUndefined()
  expect(long.client.cancel).toHaveBeenCalledWith('apart')
  expect(await toollessAnswer(question, cut.connect)).toBeUndefined()
  const slow = fixture(
    engine,
    () =>
      new Promise((_resolve, reject) => {
        slow.client.close.mockImplementation(() => reject(new Error('closed')))
      }),
  )

  await expect(toollessAnswer({ ...question, timeoutMs: 10 }, slow.connect)).rejects.toThrow()
  expect(slow.client.cancel).toHaveBeenCalledWith('apart')
})
