import { randomBytes } from 'node:crypto'

import { describe, expect, test } from 'bun:test'

import { answerPermissionRequest } from '@/lib/claude-code-preview/openab-acp-permission'

import { readTurnCredential } from './turn-credential'
import { runWakeTurn, turnPermission, turnTransportOk } from './wake-turn'

import type { TurnDeps } from './wake-turn'
import type { WakeBatch } from './wake-worker'

const keys = { current: { id: 'k', key: randomBytes(32) } }
const batch: WakeBatch = {
  botId: 'bot',
  teamId: 'team',
  ownerId: 'owner',
  generation: 4,
  contactIds: ['c1'],
  messageIds: ['m1'],
}
const options = [
  { optionId: 'yes', name: 'Allow', kind: 'allow_once' },
  { optionId: 'always', name: 'Always', kind: 'allow_always' },
  { optionId: 'no', name: 'Reject', kind: 'reject_once' },
]
const ask = (name: string | undefined, title = 'Use tool?') =>
  turnPermission({
    sessionId: 's',
    toolCall: { toolCallId: 't', title, ...(name === undefined ? {} : { name }) },
    options,
  })
const REPLY = 'mcp__mexerica-whatsapp__whatsapp_reply'

const RESTRICTED = {
  agentCapabilities: {
    _meta: {
      'dev.openab/permissionRelay': true,
      'dev.openab/adapterVersion': 'claude-agent-acp@0.74.0+mexerica-whatsapp',
    },
  },
}

function fakeClient(onPrompt?: () => Promise<void>, init: Record<string, unknown> = RESTRICTED) {
  const seen = {
    sessions: [] as unknown[][],
    prompts: [] as string[],
    cancelled: 0,
    closed: 0,
    sessionsClosed: [] as string[],
    permission: undefined as unknown,
  }
  const client = {
    initialize: async () => init,
    createSession: async (...args: unknown[]) => {
      seen.sessions.push(args)

      return { sessionId: 's1' }
    },
    prompt: async (_s: string, text: string, _d: unknown, _u: unknown, permission: unknown) => {
      seen.prompts.push(text)
      seen.permission = permission
      await onPrompt?.()

      return {}
    },
    cancel: () => {
      seen.cancelled++
    },
    closeSession: async (sessionId: string) => {
      seen.sessionsClosed.push(sessionId)

      return {}
    },
    close: () => {
      seen.closed++
    },
  }

  return { client, seen }
}

const deps = (patch: Partial<TurnDeps>): TurnDeps => ({
  runtimeUrl: 'ws://runtime/acp',
  runtimeKey: 'key',
  mcpUrl: 'https://server/mexerica-whatsapp-turn/mcp',
  keys: () => keys,
  hold: async () => true,
  ...patch,
})

describe('wake turn', () => {
  test('allows only the turn’s own WhatsApp tools, by name, once per call', async () => {
    expect(await ask(REPLY)).toEqual({
      outcome: { outcome: 'selected', optionId: 'yes' },
    })
    expect(await ask(REPLY, 'Bash')).toEqual({ outcome: { outcome: 'selected', optionId: 'yes' } })
    expect(await ask(undefined, REPLY)).toEqual({
      outcome: { outcome: 'selected', optionId: 'no' },
    })
    expect(await ask('Bash', REPLY)).toEqual({ outcome: { outcome: 'selected', optionId: 'no' } })
    for (const title of [
      'Bash',
      'Read',
      'mcp__other__whatsapp_reply',
      'mcp__mexerica-whatsapp__other',
      'mcp__mexerica-whatsapp__whatsapp_reply extra',
    ])
      expect(await ask(title, REPLY)).toEqual({ outcome: { outcome: 'selected', optionId: 'no' } })
  })

  test('the tool name the agent sends reaches the decision; the title alone never does', async () => {
    const answers: unknown[] = []
    const answer = (toolCall: Record<string, unknown>) =>
      answerPermissionRequest({
        params: { sessionId: 's', toolCall: { toolCallId: 't', ...toolCall }, options },
        targets: [{ sessionId: 's', onPermissionRequest: turnPermission }],
        send: (result) => answers.push(result),
      })

    await answer({ title: 'Reply on WhatsApp', name: REPLY })
    await answer({ title: REPLY })
    await answer({ title: REPLY, name: 42 })
    expect(answers).toEqual([
      { outcome: { outcome: 'selected', optionId: 'yes' } },
      { outcome: { outcome: 'selected', optionId: 'no' } },
      { outcome: { outcome: 'selected', optionId: 'no' } },
    ])
  })

  test('both hops of the turn are encrypted or stay inside the cluster', () => {
    const svc = 'http://backend.mexerica.svc:3000/mexerica-whatsapp-turn/mcp'

    expect(turnTransportOk('ws://whatsapp-runtime.mexerica.svc:8080/acp', svc)).toBe(true)
    expect(turnTransportOk('wss://runtime.example/acp', 'https://api.example/mcp')).toBe(true)
    expect(turnTransportOk('ws://runtime.example/acp', svc)).toBe(false)
    expect(
      turnTransportOk('ws://whatsapp-runtime.mexerica.svc:8080/acp', 'http://api.example/mcp'),
    ).toBe(false)
    expect(turnTransportOk('ws://whatsapp-runtime.mexerica.svc:8080/acp', 'nope')).toBe(false)
    expect(turnTransportOk('http://runtime.example/acp', svc)).toBe(false)
  })

  test('opens a new session with only the turn MCP and a credential for this batch', async () => {
    const { client, seen } = fakeClient()
    const result = await runWakeTurn(deps({ connect: async () => client }), batch, 'lease')
    const [cwd, servers] = seen.sessions[0] as [string, { headers: { value: string }[] }[]]
    const credential = servers[0]?.headers[0]?.value.replace('Bearer ', '') ?? ''

    expect(result).toBe('done')
    expect(cwd).toBe('/workspace')
    expect(servers).toHaveLength(1)
    expect(servers[0]).toMatchObject({ name: 'mexerica-whatsapp', type: 'http' })
    expect(readTurnCredential(keys, credential, new Date())).toMatchObject({
      botId: 'bot',
      generation: 4,
      leaseId: 'lease',
      contactIds: ['c1'],
    })
    expect(seen.sessions[0]).toHaveLength(2)
    expect(seen.prompts[0]).toContain('contactId c1')
    expect(seen.prompts[0]).not.toContain('m1')
    expect(seen.permission).toBe(turnPermission)
    expect(seen.sessionsClosed).toEqual(['s1'])
    expect(seen.closed).toBe(1)
  })

  test('gives no credential or prompt to a runtime that is not the restricted image', async () => {
    const plain = {
      'dev.openab/permissionRelay': true,
      'dev.openab/adapterVersion': 'claude-agent-acp@0.74.0',
    }
    const noRelay = { 'dev.openab/adapterVersion': 'claude-agent-acp@0.74.0+mexerica-whatsapp' }

    for (const init of [
      {},
      { agentCapabilities: { _meta: plain } },
      { agentCapabilities: { _meta: noRelay } },
    ]) {
      const { client, seen } = fakeClient(undefined, init)

      expect(await runWakeTurn(deps({ connect: async () => client }), batch, 'lease')).toBe(
        'failed',
      )
      expect(seen.sessions).toHaveLength(0)
      expect(seen.prompts).toHaveLength(0)
      expect(seen.closed).toBe(1)
    }
  })

  test('never starts without the lease, and cancels when the lease is lost', async () => {
    let connected = 0
    const none = await runWakeTurn(
      deps({
        hold: async () => false,
        connect: async () => {
          connected++

          return fakeClient().client
        },
      }),
      batch,
      'lease',
    )

    expect(none).toBe('lost')
    expect(connected).toBe(0)

    let holds = 0
    const { client, seen } = fakeClient(() => new Promise((done) => setTimeout(done, 80)))
    const lost = await runWakeTurn(
      deps({ connect: async () => client, holdEveryMs: 10, hold: async () => holds++ === 0 }),
      batch,
      'lease',
    )

    expect(lost).toBe('lost')
    expect(seen.cancelled).toBe(1)
    expect(seen.sessionsClosed).toEqual(['s1'])
    expect(seen.closed).toBe(1)
  })
})
