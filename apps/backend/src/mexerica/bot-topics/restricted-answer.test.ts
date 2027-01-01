import { expect, mock, test } from 'bun:test'

import { TOOLLESS_TURN_ENV, TOOLLESS_TURN_MARK } from '@/mexerica/berga/autopilot-toolless'

import { isolatedTopicAnswer } from './restricted-answer'

const endpoint = {
  url: 'ws://runtime.invalid/acp',
  authKey: 'fixture',
  provider: 'claude-code',
} as const
const defaults = {
  endpoint,
  text: 'Which version ships?',
  model: 'model-selected',
  signal: new AbortController().signal,
}
const capabilities = {
  agentCapabilities: {
    mcpCapabilities: { http: true },
    _meta: {
      'dev.openab/permissionRelay': true,
      'dev.openab/sessionAuthority': 2,
      'dev.openab/adapterVersion': `claude-agent-acp@1.0.0+${TOOLLESS_TURN_MARK}`,
    },
  },
}

function fixture(initialized: Record<string, unknown>, output = 'Version two.') {
  type Client = Awaited<ReturnType<NonNullable<Parameters<typeof isolatedTopicAnswer>[1]>>>
  const createSession = mock(() => Promise.resolve({ sessionId: 'isolated' }))
  const closeSession = mock(() => Promise.resolve({}))
  const reply: Client['prompt'] = async (_id, text, delta, updates, onPermission) => {
    expect(text).toContain(defaults.text)
    expect(updates).toBeUndefined()
    expect(
      await onPermission?.({
        sessionId: 'isolated',
        toolCall: { toolCallId: 'test', title: 'Fixture action', name: 'Bash' },
        options: [
          { kind: 'allow_once', optionId: 'allow', name: 'Allow' },
          { kind: 'reject_once', optionId: 'reject', name: 'Reject' },
        ],
      }),
    ).toEqual({ outcome: { outcome: 'selected', optionId: 'reject' } })
    delta(output)

    return { stopReason: 'end_turn' }
  }
  const prompt = mock(reply)
  const connect = mock(() =>
    Promise.resolve({
      initialize: () => Promise.resolve(initialized),
      createSession,
      prompt,
      closeSession,
      cancel: mock(),
      close: mock(),
    } satisfies Client),
  )

  return { createSession, closeSession, prompt, connect }
}

test('the chosen connection can answer with no MCP, history, tools or saved permission', async () => {
  const live = fixture(capabilities)

  expect(await isolatedTopicAnswer(defaults, live.connect)).toBe('Version two.')
  expect(live.connect).toHaveBeenCalledWith(endpoint)
  expect(live.createSession).toHaveBeenCalledWith('/workspace', [], expect.any(String), {
    provider: 'claude-code',
    env: { [TOOLLESS_TURN_ENV]: '1' },
    defaults: { model: 'model-selected' },
  })
  expect(live.closeSession).toHaveBeenCalledWith('isolated')
})

test('unmarked hosts and unsafe providers never receive the question or an MCP server', async () => {
  const legacy = fixture({})

  expect(await isolatedTopicAnswer(defaults, legacy.connect)).toBeUndefined()
  expect(legacy.createSession).not.toHaveBeenCalled()
  expect(legacy.prompt).not.toHaveBeenCalled()
  legacy.connect.mockClear()
  expect(
    await isolatedTopicAnswer(
      { ...defaults, endpoint: { ...endpoint, provider: 'codex' } },
      legacy.connect,
    ),
  ).toBeUndefined()
  expect(legacy.connect).not.toHaveBeenCalled()
  expect(
    await isolatedTopicAnswer(defaults, fixture(capabilities, 'NO_ANSWER').connect),
  ).toBeUndefined()
})

test('an Agent on Pi answers its topic once its computer proves the session has no tools', async () => {
  const pi = { ...defaults, endpoint: { ...endpoint, provider: 'pi' as const } }
  const says = (version: string) => ({
    agentCapabilities: {
      mcpCapabilities: { http: false },
      _meta: {
        ...capabilities.agentCapabilities._meta,
        'dev.openab/adapterVersion': version,
      },
    },
  })
  const live = fixture(says(`pi-acp@0.0.34+${TOOLLESS_TURN_MARK}`))

  expect(await isolatedTopicAnswer(pi, live.connect)).toBe('Version two.')
  const old = fixture(says('pi-acp@0.0.34'))

  expect(await isolatedTopicAnswer(pi, old.connect)).toBeUndefined()
  expect(old.createSession).not.toHaveBeenCalled()
})
