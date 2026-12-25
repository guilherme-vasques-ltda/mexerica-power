// The watchdog wired into the ACP client, driven by a scripted runtime socket.
import { describe, expect, test } from 'bun:test'

import { connect, promptId, update } from './scripted-runtime'

import type { ScriptedSocket } from './scripted-runtime'
import type { PreviewAgentUpdate } from '@/lib/claude-code-preview/openab-acp-client'

const heartbeat = (sessionId: string) => update(sessionId, { sessionUpdate: 'session_info_update' })

function heartbeats(socket: ScriptedSocket, sessionId: string) {
  const timer = setInterval(() => {
    socket.receive(heartbeat(sessionId))
  }, 10)

  return () => {
    clearInterval(timer)
  }
}

// Windows wide enough that setting up the wait never races them, still passed many times over.
const slow = { promptTimeoutMs: 120, promptProgressTimeoutMs: 180 }
const slowSilence = 800

describe('turn watchdog in the ACP client', () => {
  test('a silent turn with no tool running still stops at the progress window, once', async () => {
    const { client, socket } = await connect()
    const prompting = client.prompt('s-stuck', 'hi', () => {})

    await promptId(socket)
    const stop = heartbeats(socket, 's-stuck')

    try {
      await expect(prompting).rejects.toThrow('no turn progress')
    } finally {
      stop()
    }
    await Bun.sleep(30)
    const cancels = socket.sent.filter((frame) => frame.includes('session/cancel'))

    expect(cancels).toHaveLength(1)
  })

  test('a tool running past the progress window turns the turn quiet without stopping it', async () => {
    const { client, socket } = await connect()
    const updates: PreviewAgentUpdate[] = []
    let settled = false
    const prompting = client
      .prompt(
        's-build',
        'hi',
        () => {},
        (u) => updates.push(u),
      )
      .finally(() => {
        settled = true
      })
    const id = await promptId(socket)

    socket.receive(
      update('s-build', { sessionUpdate: 'tool_call', toolCallId: 'build', status: 'in_progress' }),
    )
    const stop = heartbeats(socket, 's-build')

    await Bun.sleep(200)
    stop()
    expect(settled).toBe(false)
    expect(socket.sent.some((frame) => frame.includes('session/cancel'))).toBe(false)
    expect(updates.filter((u) => u.kind === 'turn-quiet')).toEqual([
      { kind: 'turn-quiet', quiet: true, since: expect.any(Number) },
    ])

    socket.receive(
      update('s-build', {
        sessionUpdate: 'tool_call_update',
        toolCallId: 'build',
        status: 'completed',
      }),
    )
    expect(updates.filter((u) => u.kind === 'turn-quiet').at(-1)).toMatchObject({ quiet: false })
    socket.receive({ jsonrpc: '2.0', id, result: { stopReason: 'end_turn' } })
    await expect(prompting).resolves.toEqual({ stopReason: 'end_turn' })
  })

  test('a turn waiting on a permission decision is never stopped for lack of progress', async () => {
    const { client, socket } = await connect(slow)
    let decide: (() => void) | undefined
    let settled = false
    const prompting = client
      .prompt(
        's-ask',
        'hi',
        () => {},
        undefined,
        () =>
          new Promise((resolve) => {
            decide = () => resolve({ outcome: { outcome: 'selected', optionId: 'allow' } })
          }),
      )
      .finally(() => {
        settled = true
      })
    const id = await promptId(socket)

    socket.receive({
      jsonrpc: '2.0',
      id: 900,
      method: 'session/request_permission',
      params: {
        sessionId: 's-ask',
        toolCall: { toolCallId: 'perm', title: 'Run' },
        options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }],
      },
    })
    const stop = heartbeats(socket, 's-ask')

    await Bun.sleep(slow.promptProgressTimeoutMs * 2)
    expect(settled).toBe(false)
    decide?.()
    await Bun.sleep(0)
    stop()
    expect(socket.sent.some((frame) => frame.includes('"id":900'))).toBe(true)
    socket.receive({ jsonrpc: '2.0', id, result: { stopReason: 'end_turn' } })
    await expect(prompting).resolves.toEqual({ stopReason: 'end_turn' })
  })

  test('a pending decision with no frame at all, past every deadline, keeps the session', async () => {
    const { client, socket } = await connect(slow)
    let decide: (() => void) | undefined
    let settled = false
    const prompting = client
      .prompt(
        's-quiet-ask',
        'hi',
        () => {},
        undefined,
        () =>
          new Promise((resolve) => {
            decide = () => resolve({ outcome: { outcome: 'selected', optionId: 'allow' } })
          }),
      )
      .finally(() => {
        settled = true
      })
    const id = await promptId(socket)

    socket.receive({
      jsonrpc: '2.0',
      id: 901,
      method: 'session/request_permission',
      params: {
        sessionId: 's-quiet-ask',
        toolCall: { toolCallId: 'perm', title: 'Run' },
        options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }],
      },
    })
    // Several inactivity and progress windows go by with no frame at all.
    await Bun.sleep(slowSilence)
    expect(settled).toBe(false)
    expect(socket.sent.some((frame) => frame.includes('session/cancel'))).toBe(false)
    expect(socket.readyState).toBe(1)
    decide?.()
    await Bun.sleep(0)
    socket.receive({ jsonrpc: '2.0', id, result: { stopReason: 'end_turn' } })
    await expect(prompting).resolves.toEqual({ stopReason: 'end_turn' })
  })

  test('a running tool silent longer than every window is not aborted', async () => {
    const { client, socket } = await connect(slow)
    const updates: PreviewAgentUpdate[] = []
    let settled = false
    const prompting = client
      .prompt(
        's-silent-tool',
        'hi',
        () => {},
        (u) => updates.push(u),
      )
      .finally(() => {
        settled = true
      })
    const id = await promptId(socket)

    socket.receive(
      update('s-silent-tool', {
        sessionUpdate: 'tool_call',
        toolCallId: 'build',
        status: 'in_progress',
      }),
    )
    await Bun.sleep(slowSilence)
    expect(settled).toBe(false)
    expect(socket.sent.some((frame) => frame.includes('session/cancel'))).toBe(false)
    expect(socket.readyState).toBe(1)
    expect(updates.filter((u) => u.kind === 'turn-quiet')).toHaveLength(1)
    socket.receive(
      update('s-silent-tool', {
        sessionUpdate: 'tool_call_update',
        toolCallId: 'build',
        status: 'completed',
      }),
    )
    socket.receive({ jsonrpc: '2.0', id, result: { stopReason: 'end_turn' } })
    await expect(prompting).resolves.toEqual({ stopReason: 'end_turn' })
  })

  test('with no tool and no person, total silence still ends the turn once', async () => {
    const { client, socket } = await connect()
    const prompting = client.prompt('s-dead', 'hi', () => {})

    await promptId(socket)
    await expect(prompting).rejects.toThrow('timed out')
    await Bun.sleep(30)
    expect(socket.sent.filter((frame) => frame.includes('session/cancel'))).toHaveLength(1)
  })

  test('a dropped connection is still reported as lost, not as a stall', async () => {
    const { client, socket } = await connect()
    const prompting = client.prompt('s-drop', 'hi', () => {})

    await promptId(socket)
    socket.receive(
      update('s-drop', { sessionUpdate: 'tool_call', toolCallId: 't', status: 'in_progress' }),
    )
    socket.close()
    await expect(prompting).rejects.not.toThrow('no turn progress')
  })
})
