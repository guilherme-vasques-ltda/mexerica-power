import { expect, mock, test } from 'bun:test'

import { promptRestrictedVoice, VOICE_PROFILE } from './restricted-session'
import type { OpenAbAcpClient } from '@/lib/claude-code-preview/openab-acp-client'

const initialized = (version: string, permissionRelay = true) => ({
  agentCapabilities: {
    mcpCapabilities: { http: true },
    _meta: {
      'dev.openab/permissionRelay': permissionRelay,
      'dev.openab/sessionAuthority': 2,
      'dev.openab/adapterVersion': `claude-agent-acp@0.74.0+${version}`,
    },
  },
})
const endpoint = {
  provider: 'claude-code' as const,
  url: 'wss://runtime.invalid/acp',
  authKey: 'fixture',
}
const signal = new AbortController().signal
const turn = {
  endpoint,
  signal,
  voice: { text: 'Current request', history: 'History' },
  onTextDelta: () => {},
}

function runtime(version: string, permissionRelay = true) {
  const client = {
    initialize: mock(async () => initialized(version, permissionRelay)),
    createSession: mock(async () => ({ sessionId: 'disposable' })),
    prompt: mock(async (..._args: Parameters<OpenAbAcpClient['prompt']>) => ({
      stopReason: 'end_turn',
    })),
    closeSession: mock(async () => ({})),
    cancel: mock(() => {}),
    close: mock(() => {}),
  }

  return { client, connect: mock(async () => client) }
}

test('opens a new disposable session with the restricted profile on the verified connection', async () => {
  const { client, connect } = runtime(VOICE_PROFILE)
  const server = (name: string) => ({
    name,
    type: 'http' as const,
    url: 'https://tools.invalid',
    headers: [],
  })
  const tools = server('nuphos-tools')

  await expect(
    promptRestrictedVoice(
      { ...turn, mcpServers: [server('nuphos-credentials'), tools, server('custom')] },
      connect,
    ),
  ).resolves.toEqual({ stopReason: 'end_turn' })
  expect(connect).toHaveBeenCalledTimes(1)
  expect(client.initialize).toHaveBeenCalledTimes(1)
  expect(client.createSession).toHaveBeenCalledWith('/workspace', [tools], undefined, {
    provider: 'claude-code',
    env: { MEXERICA_VOICE_TURN: '1' },
  })
  expect(client.prompt.mock.calls[0]).toEqual([
    'disposable',
    'Current request',
    turn.onTextDelta,
    undefined,
    undefined,
    undefined,
    undefined,
    [],
    'History',
  ])
  expect(client.closeSession).toHaveBeenCalledWith('disposable')
  expect(client.close).toHaveBeenCalledTimes(1)
})

test('unverified versions and runtimes without permission relay receive neither session nor prompt', async () => {
  for (const [version, relay] of [
    ['', true],
    [`${VOICE_PROFILE}0`, true],
    [VOICE_PROFILE, false],
  ] as const) {
    const { client, connect } = runtime(version, relay)

    await expect(promptRestrictedVoice(turn, connect)).rejects.toMatchObject({
      code: 'voice_engine_closed',
    })
    expect(client.createSession).not.toHaveBeenCalled()
    expect(client.prompt).not.toHaveBeenCalled()
    expect(client.close).toHaveBeenCalledTimes(1)
  }
})

test('failed session creation is refused and never retried with a normal session', async () => {
  const { client, connect } = runtime(VOICE_PROFILE)

  client.createSession.mockRejectedValueOnce(new Error('disconnected'))
  await expect(promptRestrictedVoice(turn, connect)).rejects.toMatchObject({
    code: 'voice_engine_closed',
  })
  expect(client.createSession).toHaveBeenCalledTimes(1)
  expect(client.prompt).not.toHaveBeenCalled()
  expect(client.close).toHaveBeenCalledTimes(1)
})

test('a resume or ambiguous held turn has no prompt and opens no runtime', async () => {
  const { connect } = runtime(VOICE_PROFILE)

  await expect(promptRestrictedVoice({ ...turn, voice: null }, connect)).rejects.toMatchObject({
    code: 'voice_engine_closed',
  })
  expect(connect).not.toHaveBeenCalled()
})

test('oversized metadata cannot silently lose the voice profile flag', async () => {
  const { connect } = runtime(VOICE_PROFILE)

  await expect(
    promptRestrictedVoice({ ...turn, systemPrompt: 'x'.repeat(256 * 1024) }, connect),
  ).rejects.toMatchObject({ code: 'voice_engine_closed' })
  expect(connect).not.toHaveBeenCalled()
})
