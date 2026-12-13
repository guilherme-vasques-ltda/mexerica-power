import { randomBytes } from 'node:crypto'

import { describe, expect, test } from 'bun:test'

import { OpenAbRpcError } from '@/lib/claude-code-preview/acp-refusal-notice'
import { answerPermissionRequest } from '@/lib/claude-code-preview/openab-acp-permission'
import { sessionMeta } from '@/lib/claude-code-preview/openab-acp-session'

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

const TURN_RUNTIME = {
  agentCapabilities: {
    mcpCapabilities: { http: true, sse: false },
    _meta: {
      'dev.openab/permissionRelay': true,
      'dev.openab/adapterVersion': 'claude-agent-acp@0.74.0+mexerica-whatsapp-turn.1',
    },
  },
}

function fakeClient(onPrompt?: () => Promise<void>, init: Record<string, unknown> = TURN_RUNTIME) {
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
  runtime: async () => ({ url: 'wss://runtime.example/acp', authKey: 'key', runtimeId: 'r1' }),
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

  test('both hops of the turn are encrypted, inside a cluster too', () => {
    const svc = 'http://backend.mexerica.svc:3000/mexerica-whatsapp-turn/mcp'

    expect(turnTransportOk('wss://runtime.example/acp', 'https://api.example/mcp')).toBe(true)
    expect(turnTransportOk('ws://whatsapp-runtime.mexerica.svc:8080/acp', svc)).toBe(false)
    expect(turnTransportOk('wss://runtime.example/acp', svc)).toBe(false)
    expect(turnTransportOk('ws://runtime.example/acp', 'https://api.example/mcp')).toBe(false)
    expect(turnTransportOk('nuphos-device:abc', 'https://api.example/mcp')).toBe(false)
    const computer = 'nuphos-device://runtime/owner/mac?team=team'

    expect(turnTransportOk(computer, 'https://api.example/mcp')).toBe(true)
    expect(turnTransportOk(computer, svc)).toBe(false)
    expect(turnTransportOk('wss://runtime.example/acp', 'nope')).toBe(false)
    expect(turnTransportOk('wss://runtime.example/acp', 'https://u:p@api.example/mcp')).toBe(false)
    expect(turnTransportOk('wss://runtime.example/acp', 'https://api.example/mcp#x')).toBe(false)
  })

  test('a runtime that refuses its sign-in during the turn is told to the owner', async () => {
    const notes: unknown[] = []
    const { client } = fakeClient(async () => {
      throw new OpenAbRpcError('Authentication required', -32000)
    })
    const result = await runWakeTurn(
      deps({
        connect: async () => client,
        note: async (_b, refusal) => {
          notes.push(refusal)
        },
      }),
      batch,
      'lease',
    )

    expect(result).toBe('refused')
    expect(notes).toEqual(['runtime_signed_out'])
  })

  test('opens a new session with only the turn MCP and a credential for this batch', async () => {
    const { client, seen } = fakeClient()
    const notes: unknown[] = []
    const connected: string[][] = []
    const result = await runWakeTurn(
      deps({
        connect: async (url, key) => {
          connected.push([url, key])

          return client
        },
        note: async (_b, refusal) => {
          notes.push(refusal)
        },
      }),
      batch,
      'lease',
    )
    const [cwd, servers, prompt, runtime] = seen.sessions[0] as [
      string,
      { headers: { value: string }[] }[],
      unknown,
      unknown,
    ]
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
    expect(connected).toEqual([['wss://runtime.example/acp', 'key']])
    expect(prompt).toBeUndefined()
    expect(runtime).toEqual({ env: { MEXERICA_WHATSAPP_TURN: '1' } })
    expect(sessionMeta(undefined, runtime as never)._meta).toEqual({
      'dev.openab/permissionPolicy': 'relay',
      'ai.nuphos/runtimeAuthority': 2,
      claudeCode: { options: { env: { MEXERICA_WHATSAPP_TURN: '1' } } },
    })
    expect(notes).toEqual([null])
    expect(seen.prompts[0]).toContain('contactId c1')
    expect(seen.prompts[0]).not.toContain('m1')
    expect(seen.permission).toBe(turnPermission)
    expect(seen.sessionsClosed).toEqual(['s1'])
    expect(seen.closed).toBe(1)
  })

  test('gives no credential or prompt to a runtime without the WhatsApp turn profile', async () => {
    const mark = 'claude-agent-acp@0.74.0+mexerica-whatsapp-turn.1'
    const http = { http: true }

    for (const init of [
      {},
      {
        agentCapabilities: {
          mcpCapabilities: http,
          _meta: {
            'dev.openab/permissionRelay': true,
            'dev.openab/adapterVersion': 'claude-agent-acp@0.74.0',
          },
        },
      },
      {
        agentCapabilities: {
          mcpCapabilities: http,
          _meta: { 'dev.openab/adapterVersion': mark },
        },
      },
      {
        agentCapabilities: {
          mcpCapabilities: { http: false },
          _meta: { 'dev.openab/permissionRelay': true, 'dev.openab/adapterVersion': mark },
        },
      },
      {
        agentCapabilities: {
          mcpCapabilities: http,
          _meta: {
            'dev.openab/permissionRelay': true,
            'dev.openab/adapterVersion': 'codex-acp@1.1.4+mexerica-whatsapp-turn.1',
          },
        },
      },
    ]) {
      const { client, seen } = fakeClient(undefined, init)
      const notes: unknown[] = []
      const run = deps({
        connect: async () => client,
        note: async (_b, refusal) => {
          notes.push(refusal)
        },
      })

      expect(await runWakeTurn(run, batch, 'lease')).toBe('refused')
      expect(notes).toEqual(['runtime_outdated'])
      expect(seen.sessions).toHaveLength(0)
      expect(seen.prompts).toHaveLength(0)
      expect(seen.closed).toBe(1)
    }
  })

  test('never connects when the bot’s runtime is refused or its hops are not encrypted', async () => {
    for (const [runtime, reason] of [
      [async () => ({ refused: 'runtime_unpinned' as const }), 'runtime_unpinned'],
      [
        async () => ({ url: 'ws://r.mexerica.svc/acp', authKey: 'k', runtimeId: 'r1' }),
        'runtime_transport',
      ],
    ] as const) {
      let connected = 0
      const notes: unknown[] = []
      const result = await runWakeTurn(
        deps({
          runtime,
          connect: async () => {
            connected++

            return fakeClient().client
          },
          note: async (_b, refusal) => {
            notes.push(refusal)
          },
        }),
        batch,
        'lease',
      )

      expect(result).toBe('refused')
      expect(connected).toBe(0)
      expect(notes).toEqual([reason])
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
