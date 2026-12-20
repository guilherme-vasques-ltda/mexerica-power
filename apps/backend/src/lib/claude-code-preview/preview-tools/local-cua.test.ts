// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useAgentRunStore } from '@/lib/test/doubles/agent-run-store'
import { useAutoModeStore } from '@/lib/test/doubles/auto-mode-store'
import { useIdentity } from '@/lib/test/doubles/identity'
import type { AgentConversation } from '@/lib/agent/db'
import type { TeamMembership } from '@/lib/identity/types'
import { describe, expect, spyOn, test } from 'bun:test'

import { COMPUTER_PAUSED } from '@/mexerica/computer-access/standing'

import { createLocalCuaHandler, localCuaToolModule } from './local-cua'

import type { LocalCuaDeps } from './local-cua'
import type { PreviewToolContext } from '../preview-tool-context'

useAgentDb({
  getConversationBySessionId: () =>
    Promise.resolve({
      sessionId: 's1',
      userId: 'owner',
      teamId: 't1',
      participantIds: ['u1'],
    } as AgentConversation),
})
useIdentity({ getTeamMembership: () => Promise.resolve({ role: 'EDITOR' } as TeamMembership) })
useAutoModeStore({ getSessionBypass: () => Promise.resolve(false) })
useAgentRunStore({ getActiveAgentRunForSession: () => Promise.resolve(null) })

type Listener = (event: { data?: unknown }) => void

/** A device that answers each call with `respond`, recording what it was sent. */
function fakeDevice(respond: (call: Record<string, unknown>, socket: FakeSocket) => void) {
  const sockets: FakeSocket[] = []

  return {
    sockets,
    connect: () => {
      const socket = new FakeSocket(respond)

      sockets.push(socket)

      return socket
    },
  }
}

class FakeSocket {
  sent: Record<string, unknown>[] = []
  closed = false
  private listeners = new Map<string, Listener[]>()

  constructor(private respond: (call: Record<string, unknown>, socket: FakeSocket) => void) {}

  addEventListener(type: string, listener: Listener) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener])
  }

  emit(type: string, data?: unknown) {
    for (const listener of this.listeners.get(type) ?? [])
      listener(data === undefined ? {} : { data: JSON.stringify(data) })
  }

  send(data: string) {
    const message = JSON.parse(data) as Record<string, unknown>

    this.sent.push(message)
    this.respond(message, this)
  }

  close() {
    this.closed = true
  }

  async connect() {
    this.emit('open')
  }
}

const ctx: PreviewToolContext = {
  userId: 'u1',
  teamId: 't1',
  sessionId: 's1',
  turnKey: 'turn-1',
  locale: 'en',
}

function deps(overrides: Partial<LocalCuaDeps>): LocalCuaDeps {
  return {
    devices: async () => [{ deviceId: 'mac', label: 'MacBook' }],
    isMember: async () => true,
    owner: async () => 'host-owner',
    standing: async () => true,
    grantConversation: async () => {},
    stopMark: async () => undefined,
    connect: fakeDevice(() => {}).connect,
    approve: async () => true,
    publish: async () => {},
    audit: async () => {},
    timeoutMs: 1_000,
    ...overrides,
  }
}

const image = { type: 'image' as const, data: 'cG5n', mimeType: 'image/png' }

describe('local_cua', () => {
  test('relays the call with the conversation and turn, and returns the device result as-is', async () => {
    const device = fakeDevice((message, socket) => {
      if (message.t === 'call')
        socket.emit('message', {
          t: 'result',
          result: { content: [{ type: 'text', text: 'ok' }, image] },
        })
    })
    const frames: Record<string, unknown>[] = []
    const { config } = await import('@/config')
    const result = await createLocalCuaHandler(
      ctx,
      deps({
        connect: device.connect,
        publish: async (_ctx, frame) => {
          frames.push(frame)
        },
      }),
    )({ code: 'await cua.getState()' })

    expect(device.sockets[0]?.sent[0]).toEqual({
      t: 'call',
      session: 's1',
      turn: 'turn-1',
      code: 'await cua.getState()',
      computerAccess: 'apps',
    })
    expect(result.content).toEqual([{ type: 'text', text: 'ok' }, image])
    expect(frames.at(-1)).toMatchObject({
      type: 'tool-output-available',
      output: config.mexericaSkyberga.enabled
        ? { completed: true }
        : [
            { type: 'text', text: 'ok' },
            { type: 'image', mimeType: 'image/png' },
          ],
    })
    expect(device.sockets[0]?.closed).toBe(true)
  })

  test('relays a Cua Driver tool call as the tool and its arguments', async () => {
    const device = fakeDevice((message, socket) => {
      if (message.t === 'call')
        socket.emit('message', { t: 'result', result: { content: [image] } })
    })
    const result = await createLocalCuaHandler(
      ctx,
      deps({ connect: device.connect }),
    )({ tool: 'click', arguments: { pid: 42, x: 10, y: 20 } })

    expect(device.sockets[0]?.sent[0]).toEqual({
      t: 'call',
      session: 's1',
      turn: 'turn-1',
      tool: 'click',
      arguments: { pid: 42, x: 10, y: 20 },
      computerAccess: 'apps',
    })
    expect(result.content).toEqual([image])
  })

  test.each([
    {
      args: {
        tool: 'type_text',
        arguments: { text: 'pass🔑', target: { title: 'Private vault' }, password: 'secret' },
      },
      summary: 'tool=type_text category=input target=redacted characters=5',
    },
    {
      args: { code: 'secret()', title: 'Private title' },
      summary: 'tool=js category=script target=redacted characters=8',
    },
    {
      args: { tool: 'run_script', arguments: { script: 'secret()' } },
      summary: 'tool=run_script category=script target=redacted characters=8',
    },
    {
      args: { tool: 'run_steps', arguments: { steps: [{ text: 'secret' }] } },
      summary: 'tool=run_steps category=batch target=redacted',
    },
    {
      args: {
        tool: 'secret-as-tool-name',
        arguments: { url: 'https://private.test/?token=secret' },
      },
      summary: 'tool=unknown category=other target=redacted',
    },
  ])('audits only safe metadata for $summary', async ({ args, summary }) => {
    const commands: string[] = []
    const device = fakeDevice((message, socket) => {
      if (message.t === 'call') socket.emit('message', { t: 'result', result: { content: [] } })
    })

    await createLocalCuaHandler(
      ctx,
      deps({
        connect: device.connect,
        audit: async (entry) => {
          commands.push(entry.command)
        },
      }),
    )(args)

    expect(commands).toEqual(Array(2).fill(`[computer-use] ${summary}`))
  })

  test('a call needs exactly one of tool and code', async () => {
    const device = fakeDevice(() => {})
    const handler = createLocalCuaHandler(ctx, deps({ connect: device.connect }))

    for (const args of [{}, { tool: 'click', code: '1' }]) {
      const result = await handler(args)

      expect(result.isError).toBe(true)
      expect(result.content[0]).toMatchObject({ text: 'Pass either tool or code.' })
    }
    expect(device.sockets).toHaveLength(0)
  })

  test('a blank tool does not turn a code call into a tool call', async () => {
    const device = fakeDevice((message, socket) => {
      if (message.t === 'call') socket.emit('message', { t: 'result', result: { content: [] } })
    })

    await createLocalCuaHandler(ctx, deps({ connect: device.connect }))({ tool: ' ', code: '1' })

    expect(device.sockets[0]?.sent[0]).toMatchObject({ t: 'call', code: '1' })
    expect(device.sockets[0]?.sent[0]).not.toHaveProperty('tool')
  })

  test("answers the App's approval prompt with the user's decision", async () => {
    const asked: string[] = []
    const device = fakeDevice((message, socket) => {
      if (message.t === 'call')
        socket.emit('message', { t: 'elicit', id: 'e1', message: 'Allow Finder?', meta: {} })
      if (message.t === 'elicit-reply')
        socket.emit('message', {
          t: 'result',
          result: { content: [{ type: 'text', text: String(message.accept) }] },
        })
    })
    const result = await createLocalCuaHandler(
      ctx,
      deps({
        connect: device.connect,
        approve: async (_ctx, request) => {
          asked.push(request.message)

          return false
        },
      }),
    )({ code: 'let app = await cua.getApp("Finder")' })

    expect(asked).toEqual(['Allow Finder?'])
    expect(device.sockets[0]?.sent[1]).toEqual({ t: 'elicit-reply', id: 'e1', accept: false })
    expect(result.content).toEqual([{ type: 'text', text: 'false' }])
  })

  test("the owner's own Bot skips the app card where the computer says so, and is asked otherwise (MEP-1241)", async () => {
    const run = async (skip: boolean) => {
      const asked: string[] = []
      const seen: unknown[] = []
      const device = fakeDevice((message, socket) => {
        if (message.t === 'call')
          socket.emit('message', { t: 'elicit', id: 'e1', message: 'Allow Finder?', meta: {} })
        if (message.t === 'elicit-reply')
          socket.emit('message', { t: 'result', result: { content: [] } })
      })

      await createLocalCuaHandler(
        ctx,
        deps({
          connect: device.connect,
          skipAppCard: async (_ctx, owner, deviceId) => {
            seen.push([owner, deviceId])

            return skip
          },
          approve: async (_ctx, request) => {
            asked.push(request.message)

            return false
          },
        }),
      )({ code: 'let app = await cua.getApp("Finder")' })

      return { asked, seen, reply: device.sockets[0]?.sent[1] }
    }
    const skipped = await run(true)
    const kept = await run(false)

    expect(skipped.asked).toEqual([])
    expect(skipped.seen).toEqual([['host-owner', 'mac']])
    expect(skipped.reply).toEqual({ t: 'elicit-reply', id: 'e1', accept: true })
    expect(kept.asked).toEqual(['Allow Finder?'])
    expect(kept.reply).toEqual({ t: 'elicit-reply', id: 'e1', accept: false })
  })

  test('a shared turn still refuses a device whose conversation authority was revoked', async () => {
    const device = fakeDevice(() => {})
    const result = await createLocalCuaHandler(
      { ...ctx, conversationOwnerUserId: 'someone-else' },
      deps({ connect: device.connect, owner: async () => null }),
    )({ code: 'await cua.getState()' })

    expect(result.isError).toBe(true)
    expect(device.sockets).toHaveLength(0)
  })

  test('asks for a device when several are selected', async () => {
    const result = await createLocalCuaHandler(
      ctx,
      deps({
        devices: async () => [
          { deviceId: 'm1', label: 'M1' },
          { deviceId: 'm5', label: 'M5' },
        ],
      }),
    )({ code: 'await cua.getState()' })

    expect(result.content[0]).toMatchObject({ text: expect.stringContaining('m1 (M1), m5 (M5)') })
  })

  test('a device that cannot serve Computer Use fails the call and is audited', async () => {
    const outcomes: string[] = []
    const device = fakeDevice(() => {})
    const result = await createLocalCuaHandler(
      ctx,
      deps({
        connect: () => {
          const socket = device.connect()

          socket.connect = async () => socket.emit('close')

          return socket
        },
        audit: async (entry) => {
          outcomes.push(entry.outcome)
        },
      }),
    )({ code: 'await cua.getState()' })

    expect(result.isError).toBe(true)
    expect(outcomes).toEqual(['unknown', 'device_offline'])
  })

  test('an actor without use on the device gets an error and nothing reaches the device', async () => {
    const device = fakeDevice(() => {})
    const result = await createLocalCuaHandler(
      ctx,
      deps({ owner: async () => null, connect: device.connect }),
    )({ code: 'await cua.getState()' })

    expect(result.isError).toBe(true)
    expect(device.sockets).toHaveLength(0)
  })

  test('outside standing access, the chat card gates the call (MEP-393)', async () => {
    const device = fakeDevice((message, socket) => {
      if (message.t === 'call')
        socket.emit('message', { t: 'result', result: { content: [{ type: 'text', text: 'ok' }] } })
    })
    const granted: string[] = []
    const result = await createLocalCuaHandler(
      ctx,
      deps({
        connect: device.connect,
        standing: async () => false,
        card: async (args) => {
          granted.push(args.label)

          return true
        },
        grantConversation: async () => {
          granted.push('conversation-grant')
        },
      }),
    )({ tool: 'get_window_state', arguments: { pid: 1, window_id: 2 } })

    expect(result.content).toEqual([{ type: 'text', text: 'ok' }])
    expect(granted[0]).toBe('MacBook')
    expect(device.sockets[0]?.sent[0]).toMatchObject({ computerAccess: 'screen' })
  })

  test('no answer on the card means nothing reaches the device (MEP-393)', async () => {
    const device = fakeDevice((message, socket) => {
      if (message.t === 'call')
        socket.emit('message', { t: 'result', result: { content: [{ type: 'text', text: 'ok' }] } })
    })
    const result = await createLocalCuaHandler(
      ctx,
      deps({
        connect: device.connect,
        standing: async () => false,
        card: async () => false,
      }),
    )({ tool: 'click', arguments: { pid: 42, x: 1, y: 2 } })

    expect(result.isError).toBe(true)
    expect(device.sockets[0]?.sent).toEqual([])
  })

  test('an actor who does not manage the computer gets no card and nothing runs (MEP-393)', async () => {
    const device = fakeDevice(() => {})
    const asked: string[] = []
    const result = await createLocalCuaHandler(
      ctx,
      deps({
        connect: device.connect,
        standing: async () => null,
        card: async (args) => {
          asked.push(args.label)

          return true
        },
      }),
    )({ tool: 'click', arguments: { pid: 1, x: 1, y: 1 } })

    expect(result.isError).toBe(true)
    expect(asked).toEqual([])
    expect(device.sockets[0]?.sent).toEqual([])
  })

  test('a chat approval is marked so the Mac lets that call through (MEP-393)', async () => {
    const device = fakeDevice((message, socket) => {
      if (message.t === 'call') socket.emit('message', { t: 'result', result: { content: [] } })
    })

    await createLocalCuaHandler(
      ctx,
      deps({ connect: device.connect, standing: async () => 'chat' }),
    )({ tool: 'click', arguments: { pid: 1, x: 1, y: 1 } })

    expect(device.sockets[0]?.sent[0]).toMatchObject({
      computerAccess: 'apps',
      approvedInChat: true,
    })
  })

  test('a call carries the cut mark read before the card, and a remembered yes is checked against it (MEP-1077)', async () => {
    const device = fakeDevice((message, socket) => {
      if (message.t === 'call') socket.emit('message', { t: 'result', result: { content: [] } })
    })
    const seen: unknown[] = []

    await createLocalCuaHandler(
      ctx,
      deps({
        connect: device.connect,
        stopMark: async (owner, deviceId, kind) => {
          seen.push(['read', owner, deviceId, kind])

          return 'mark-1'
        },
        standing: async (_ctx, _device, _kind, stopMark) => {
          seen.push(['standing', stopMark])

          return false
        },
        card: async () => {
          seen.push(['card'])

          return true
        },
        grantConversation: async (_ctx, _device, _kind, stopMark) => {
          seen.push(['grant', stopMark])
        },
      }),
    )({ tool: 'click', arguments: { pid: 1, x: 1, y: 1 } })

    expect(seen).toEqual([
      ['read', 'host-owner', 'mac', 'apps'],
      ['standing', 'mark-1'],
      ['card'],
      ['grant', 'mark-1'],
    ])
    expect(device.sockets[0]?.sent[0]).toMatchObject({
      computerAccess: 'apps',
      approvedInChat: true,
      stopMark: 'mark-1',
    })
  })

  test('an app from before cut marks gets the call as before (MEP-1077)', async () => {
    const device = fakeDevice((message, socket) => {
      if (message.t === 'call') socket.emit('message', { t: 'result', result: { content: [] } })
    })

    await createLocalCuaHandler(
      ctx,
      deps({ connect: device.connect, stopMark: async () => undefined }),
    )({ tool: 'click', arguments: { pid: 1, x: 1, y: 1 } })

    expect(device.sockets[0]?.sent[0]).toMatchObject({ computerAccess: 'apps' })
    expect(device.sockets[0]?.sent[0]).not.toHaveProperty('stopMark')
  })

  test('a cut mark that cannot be confirmed shows no card and sends nothing (MEP-1077)', async () => {
    for (const stopMark of [
      async () => null,
      async () => {
        throw new Error('presence unavailable')
      },
    ]) {
      const device = fakeDevice(() => {})
      const asked: string[] = []
      const result = await createLocalCuaHandler(
        ctx,
        deps({
          connect: device.connect,
          stopMark,
          standing: async () => false,
          card: async (args) => {
            asked.push(args.label)

            return true
          },
        }),
      )({ tool: 'click', arguments: { pid: 1, x: 1, y: 1 } })

      expect(result.isError).toBe(true)
      expect(JSON.stringify(result.content)).toContain('Could not confirm')
      expect(asked).toEqual([])
      expect(device.sockets[0]?.sent).toEqual([])
    }
  })

  test('a paused computer shows no card and sends nothing (MEP-1077)', async () => {
    const device = fakeDevice(() => {})
    const asked: string[] = []
    const result = await createLocalCuaHandler(
      ctx,
      deps({
        connect: device.connect,
        stopMark: async () => COMPUTER_PAUSED,
        standing: async () => false,
        card: async (args) => {
          asked.push(args.label)

          return true
        },
      }),
    )({ tool: 'click', arguments: { pid: 1, x: 1, y: 1 } })

    expect(result.isError).toBe(true)
    expect(JSON.stringify(result.content)).toContain('paused computer use')
    expect(asked).toEqual([])
    expect(device.sockets[0]?.sent).toEqual([])
  })

  test('a stop while the card is open leaves the yes and the call on the old mark (MEP-1077)', async () => {
    const device = fakeDevice((message, socket) => {
      if (message.t === 'call') socket.emit('message', { t: 'result', result: { content: [] } })
    })
    let mark = 'before-stop'
    const remembered: unknown[] = []

    await createLocalCuaHandler(
      ctx,
      deps({
        connect: device.connect,
        stopMark: async () => mark,
        standing: async () => false,
        card: async () => {
          mark = 'after-stop'

          return true
        },
        grantConversation: async (_ctx, _device, _kind, stopMark) => {
          remembered.push(stopMark)
        },
      }),
    )({ tool: 'click', arguments: { pid: 1, x: 1, y: 1 } })

    expect(remembered).toEqual(['before-stop'])
    expect(device.sockets[0]?.sent[0]).toMatchObject({ stopMark: 'before-stop' })
  })

  test('the stream routes to the transport owner and carries the actor separately', async () => {
    const seen: string[] = []
    const device = fakeDevice((message, socket) => {
      if (message.t === 'call') socket.emit('message', { t: 'result', result: { content: [] } })
    })
    const audits: Record<string, unknown>[] = []

    await createLocalCuaHandler(
      ctx,
      deps({
        connect: (_ctx, _deviceId, owner) => {
          seen.push(owner)

          return device.connect()
        },
        audit: async (entry) => {
          audits.push(entry as Record<string, unknown>)
        },
      }),
    )({ code: 'await cua.getState()' })

    expect(seen).toEqual(['host-owner'])
    expect(audits[0]).toMatchObject({ ownerUserId: 'host-owner', actorUserId: ctx.userId })
  })
})

describe('approval on a runtime that does not ask', () => {
  const automatic = { ...ctx, turnOrigin: 'trigger' as const }

  test('an automatic OpenCode turn in Auto mode does not use Computer Use', async () => {
    const run = { ...automatic, agentRuntime: 'opencode' }
    const result = await localCuaToolModule.handlers(run).local_cua!({ tool: 'list_apps' })

    expect((result.content[0] as { text: string }).text).toStartWith(
      'Not run: Screen control needs approval',
    )
    expect(result.isError).toBe(true)
  })

  test('an automatic Codex turn in Auto mode does not use Computer Use', async () => {
    const run = { ...automatic, agentRuntime: 'codex' }
    const result = await localCuaToolModule.handlers(run).local_cua!({ tool: 'list_apps' })

    expect((result.content[0] as { text: string }).text).toStartWith(
      'Not run: Screen control needs approval',
    )
    expect(result.isError).toBe(true)
  })

  test.each([['claude-code'], ['antigravity'], [undefined]])(
    'runs local_cua as before on %p, whose own request already reaches the permission bridge',
    async (agentRuntime) => {
      const run = { ...automatic, agentRuntime }
      const result = await localCuaToolModule.handlers(run).local_cua!({})

      expect(result.content[0]).toMatchObject({ text: 'Pass either tool or code.' })
    },
  )
})

test('native text is transmitted to the device and masked in the tool frames and audit', async () => {
  const text = 'PRIVATE_TYPED_SENTINEL'
  const output = 'PRIVATE_DEVICE_RESULT'
  const frames: unknown[] = []
  const audits: unknown[] = []
  const device = fakeDevice((message, socket) => {
    if (message.t === 'call')
      socket.emit('message', { t: 'result', result: { content: [{ type: 'text', text: output }] } })
  })
  const handler = createLocalCuaHandler(
    ctx,
    deps({
      connect: device.connect,
      cuaPolicy: { allowedApps: () => [], guarded: async () => true, native: async () => true },
      publish: async (_ctx, frame) => {
        frames.push(frame)
      },
      audit: async (event) => {
        audits.push(event)
      },
    }),
  )
  const result = await handler({ tool: 'mac_type_text', arguments: { pid: 321, text } })

  expect(device.sockets[0]?.sent[0]).toMatchObject({
    tool: 'mac_type_text',
    team: 't1',
    arguments: { pid: 321, text },
    computerAccess: 'apps',
  })
  expect(JSON.stringify(result)).toContain(output)
  expect(JSON.stringify({ frames, audits })).not.toContain(text)
  expect(JSON.stringify({ frames, audits })).not.toContain(output)
  expect(frames[0]).toMatchObject({ input: { tool: 'mac_type_text', arguments: '[REDACTED]' } })
  expect(audits[0]).toMatchObject({ command: '[computer-use] mac_type_text [REDACTED]' })
})

test('native capabilities and strict arguments fail before opening the device tunnel', async () => {
  const device = fakeDevice(() => {})
  const handler = createLocalCuaHandler(
    ctx,
    deps({
      connect: device.connect,
      cuaPolicy: { allowedApps: () => [], guarded: async () => true, native: async () => false },
    }),
  )

  for (const args of [
    { tool: 'chrome_open', arguments: { url: 'https://example.test' } },
    { tool: 'chrome_read', arguments: { tab: 'yes', selector: 'input' } },
    { tool: 'mac_type_text', arguments: { text: 'text', background: true } },
    { tool: 'chrome_eval', arguments: {} },
  ])
    expect((await handler(args)).isError).toBe(true)
  expect(device.sockets).toHaveLength(0)
})

test('Skyberga privacy keeps raw input and driver output out of conversation frames', async () => {
  const { config } = await import('@/config')
  const { runtimePresenceStore } = await import('@/lib/agent/devices/local-runtime/presence')
  const presence = runtimePresenceStore()
  const before = config.mexericaSkyberga.enabled
  const frames: unknown[] = []
  const device = fakeDevice((message, socket) => {
    if (message.t === 'call')
      socket.emit('message', {
        t: 'result',
        result: { content: [{ type: 'text', text: 'private-output' }] },
      })
  })
  const lookup = spyOn(presence, 'get').mockResolvedValue(null)

  try {
    config.mexericaSkyberga.enabled = true
    const handler = createLocalCuaHandler(
      ctx,
      deps({
        connect: device.connect,
        publish: async (_, frame) => {
          frames.push(frame)
        },
      }),
    )

    await handler({ tool: 'type_text', arguments: { text: 'private-input' } })
    expect(device.sockets[0]?.sent[0]).toMatchObject({ arguments: { text: 'private-input' } })
    expect(frames).toHaveLength(2)
    expect(JSON.stringify(frames)).not.toContain('private-')
  } finally {
    lookup.mockRestore()
    config.mexericaSkyberga.enabled = before
  }
})
