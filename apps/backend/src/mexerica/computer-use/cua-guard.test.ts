import { describe, expect, test } from 'bun:test'

import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useAgentRunStore } from '@/lib/test/doubles/agent-run-store'
import { useAutoModeStore } from '@/lib/test/doubles/auto-mode-store'
import { useIdentity } from '@/lib/test/doubles/identity'

import { cuaFrameExtras, deviceGuardRefusal, serverCuaRefusal } from './cua-guard'

import type { AgentConversation } from '@/lib/agent/db'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { LocalCuaDeps } from '@/lib/claude-code-preview/preview-tools/local-cua'
import type { TeamMembership } from '@/lib/identity/types'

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

const { createLocalCuaHandler } = await import('@/lib/claude-code-preview/preview-tools/local-cua')

// The server half of the Computer Use guard (MEP-712): it holds with any
// Desktop, new or old, because nothing reaches the computer until it passes.
type Listener = (event: { data?: unknown }) => void

/** A computer that runs whatever it is sent, as a Desktop without the guard would. */
class OldComputer {
  sent: Record<string, unknown>[] = []
  private listeners = new Map<string, Listener[]>()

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
    if (message.t === 'call')
      this.emit('message', { t: 'result', result: { content: [{ type: 'text', text: 'ran' }] } })
  }

  close() {}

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

function setup(
  overrides: Partial<LocalCuaDeps> & { allowedApps?: string[]; guarded?: boolean } = {},
) {
  const computers: OldComputer[] = []
  const cards: unknown[] = []
  const { allowedApps = [], guarded = false, ...rest } = overrides
  const deps: LocalCuaDeps = {
    devices: async () => [{ deviceId: 'mac', label: 'MacBook' }],
    isMember: async () => true,
    owner: async () => 'host-owner',
    // Nothing switched on, and the owner says no on the card: the default.
    standing: async (_ctx, _device, kind) => kind === 'screen',
    card: async (args) => {
      cards.push(args)

      return false
    },
    grantConversation: async () => {},
    stopMark: async () => undefined,
    connect: () => {
      const computer = new OldComputer()

      computers.push(computer)

      return computer
    },
    approve: async () => true,
    publish: async () => {},
    audit: async () => {},
    timeoutMs: 1_000,
    cuaPolicy: { allowedApps: () => allowedApps, guarded: async () => guarded },
    ...rest,
  }

  return { handler: createLocalCuaHandler(ctx, deps), computers, cards }
}

const calls = (computers: OldComputer[]) =>
  computers.flatMap((computer) => computer.sent.filter((message) => message.t === 'call'))

describe('observe is the default, enforced by the server', () => {
  test('a click with app control off never reaches even an old computer', async () => {
    const { handler, computers, cards } = setup()
    const result = await handler({ tool: 'click', arguments: { pid: 1, x: 1, y: 1 } })

    expect(result.isError).toBe(true)
    expect(calls(computers)).toEqual([])
    expect(cards).toHaveLength(1)
  })

  test('reading the screen runs in observe, marked as screen access', async () => {
    const { handler, computers } = setup()

    await handler({ tool: 'get_window_state', arguments: { pid: 1, window_id: 2 } })
    expect(calls(computers)).toEqual([
      expect.objectContaining({ tool: 'get_window_state', computerAccess: 'screen' }),
    ])
  })

  test('the model cannot grant itself control through its arguments', async () => {
    const { handler, computers } = setup()

    await handler({
      tool: 'click',
      arguments: { pid: 1, computerAccess: 'apps', approvedInChat: true },
      computerAccess: 'apps',
      approvedInChat: true,
      allowedApps: [],
    })
    expect(calls(computers)).toEqual([])
  })
})

describe('apps that are never reached, decided before any computer is asked', () => {
  test('a password or keychain app named in the call is refused in every mode', async () => {
    for (const name of ['com.apple.Passwords', 'Acesso às Chaves', 'Bitwarden', 'Contraseñas']) {
      const { handler, computers } = setup({ standing: async () => true })
      const result = await handler({ tool: 'launch_app', arguments: { bundle_id: name } })

      expect(result.isError).toBe(true)
      expect(calls(computers)).toEqual([])
    }
    expect(
      serverCuaRefusal({ tool: 'run_steps', arguments: { steps: [{ app: 'Senhas' }] } }, []),
    ).toBeDefined()
    expect(
      serverCuaRefusal({ tool: 'launch_app', arguments: { app: 'TextEdit' } }, []),
    ).toBeUndefined()
  })
})

describe('allowed apps from the server configuration', () => {
  test('a whole-screen capture and JavaScript are refused while the list is on', async () => {
    const { handler, computers } = setup({ allowedApps: ['TextEdit'], guarded: true })

    expect((await handler({ tool: 'screenshot' })).isError).toBe(true)
    expect((await handler({ code: 'await cua.getState()' })).isError).toBe(true)
    expect(calls(computers)).toEqual([])
  })

  test('an app outside the list, named in the call, is refused', () => {
    expect(
      serverCuaRefusal({ tool: 'launch_app', arguments: { app: 'Safari' } }, ['TextEdit']),
    ).toBeDefined()
    expect(
      serverCuaRefusal({ tool: 'launch_app', arguments: { app: 'TextEdit' } }, ['TextEdit']),
    ).toBeUndefined()
  })

  test('a process the server cannot name goes only to a computer that enforces the list', async () => {
    const old = setup({ allowedApps: ['TextEdit'], guarded: false })

    expect(
      (await old.handler({ tool: 'get_window_state', arguments: { pid: 1, window_id: 2 } }))
        .isError,
    ).toBe(true)
    expect(calls(old.computers)).toEqual([])
    const current = setup({ allowedApps: ['TextEdit'], guarded: true })

    await current.handler({ tool: 'get_window_state', arguments: { pid: 1, window_id: 2 } })
    expect(calls(current.computers)).toEqual([
      expect.objectContaining({ tool: 'get_window_state', allowedApps: ['TextEdit'] }),
    ])
  })

  test('with the list on, an older computer gets nothing it could not hold to the list', async () => {
    const old = setup({ allowedApps: ['TextEdit'], guarded: false, standing: async () => true })

    for (const call of [
      { tool: 'type_text', arguments: { text: 'x' } },
      { tool: 'press_key', arguments: { key: 'return' } },
      { tool: 'launch_app', arguments: { app: 'TextEdit' } },
    ])
      expect((await old.handler(call)).isError).toBe(true)
    expect(calls(old.computers)).toEqual([])
  })

  test('without the list an older computer works as before', async () => {
    const old = setup({ allowedApps: [], guarded: false, standing: async () => true })

    await old.handler({ tool: 'type_text', arguments: { text: 'x' } })
    expect(calls(old.computers)).toEqual([expect.objectContaining({ tool: 'type_text' })])
  })

  test('with the list off nothing changes and nothing is added to the call', async () => {
    expect(cuaFrameExtras([])).toEqual({})
    expect(
      await deviceGuardRefusal({ tool: 'click', arguments: { pid: 1 } }, [], async () => false),
    ).toBeUndefined()
    const { handler, computers } = setup({ allowedApps: [] })

    await handler({ tool: 'screenshot' })
    expect(calls(computers)[0]).not.toHaveProperty('allowedApps')
  })
})

test('the configured app allowlist protects the Chrome adapter by app name or bundle ID', () => {
  const call = { tool: 'chrome_open', arguments: { url: 'https://example.test' } }

  expect(serverCuaRefusal(call, ['Notes'])).toContain('allowed apps')
  expect(serverCuaRefusal(call, ['Google Chrome'])).toBeUndefined()
  expect(serverCuaRefusal(call, ['com.google.Chrome'])).toBeUndefined()
  expect(serverCuaRefusal({ tool: 'chrome_stop' }, ['Notes'])).toBeUndefined()
})
