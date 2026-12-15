import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useAgentRunStore } from '@/lib/test/doubles/agent-run-store'
import { useAutoModeStore } from '@/lib/test/doubles/auto-mode-store'
import { useIdentity } from '@/lib/test/doubles/identity'
import type { AgentConversation } from '@/lib/agent/db'
import type { TeamMembership } from '@/lib/identity/types'
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

import { createMemoryPresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { localRuntimeStatusSchema } from '@/lib/agent/devices/local-runtime/protocol'
import { DeviceRuntimeSocket } from '@/lib/agent/devices/local-runtime/socket'
import {
  createLocalBrowserHandler,
  localBrowserToolModule,
} from '@/lib/claude-code-preview/preview-tools/local-browser'

import { deviceStatus, fillTotpProblem } from './fill-totp'

import type { TunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import type { LocalRuntimeStatus } from '@/lib/agent/devices/local-runtime/protocol'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { DeviceToolDeps } from '@/lib/claude-code-preview/preview-tools/device-tool'

// Run with: cd apps/backend && bun test src/mexerica/browser-totp/fill-totp.test.ts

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

const ctx: PreviewToolContext = {
  userId: 'u1',
  teamId: 't1',
  sessionId: 's1',
  turnKey: 'turn-1',
  locale: 'en',
}

/** A device stream: answers the call with `result`, or closes at once without the capability. */
function device(result: unknown, capable = true) {
  const opened: { purpose: string; sent: Record<string, unknown>[] }[] = []
  const connect: DeviceToolDeps['connect'] = (_ctx, _deviceId, _owner, purpose) => {
    const listeners = new Map<string, Listener[]>()
    const emit = (type: string, data?: unknown) => {
      for (const listener of listeners.get(type) ?? [])
        listener(data === undefined ? {} : { data: JSON.stringify(data) })
    }
    const record = { purpose, sent: [] as Record<string, unknown>[] }

    opened.push(record)

    return {
      addEventListener: (type: string, listener: Listener) => {
        listeners.set(type, [...(listeners.get(type) ?? []), listener])
      },
      send: (data: string) => {
        record.sent.push(JSON.parse(data) as Record<string, unknown>)
        emit('message', { t: 'result', result })
      },
      close: () => {},
      connect: async () => {
        emit(capable ? 'open' : 'close')
      },
    }
  }

  return { opened, connect }
}

const status = (value: string) => ({
  content: [{ type: 'text' as const, text: `{"status":"${value}"}` }],
})

function run(result: unknown, over: Partial<DeviceToolDeps> = {}, capable = true) {
  const totp = device(result, capable)
  const plain = device(null)
  const audits: string[] = []
  const frames: unknown[] = []
  const reads: string[] = []
  const deps: DeviceToolDeps = {
    devices: async () => [{ deviceId: 'mac', label: 'MacBook' }],
    isMember: async () => true,
    owner: async () => 'host-owner',
    connect: plain.connect,
    approve: async () => false,
    publish: async (_c, frame) => {
      frames.push(frame)
    },
    audit: async (entry) => {
      audits.push(`${entry.command} ${entry.outcome}`)
    },
    timeoutMs: 1_000,
    ...over,
  }
  const handler = createLocalBrowserHandler(
    ctx,
    deps,
    undefined,
    async (_ctx, path) => {
      reads.push(path)

      return { value: '', site: '' }
    },
    totp.connect,
  )

  return { handler, totp, plain, audits, frames, reads }
}

describe('local_browser fill_totp', () => {
  test('sends only the tab on the browser stream that needs localBrowserTotp, and answers its status', async () => {
    const { handler, totp, plain, audits, frames, reads } = run(status('filled'))
    const result = await handler({ action: 'fill_totp', tab: 7 })

    expect(result).toEqual(status('filled'))
    expect(plain.opened).toEqual([])
    expect(totp.opened).toHaveLength(1)
    expect(totp.opened[0]?.purpose).toBe('browser')
    expect(totp.opened[0]?.sent).toEqual([
      { t: 'call', session: 's1', turn: 'turn-1', action: 'fill_totp', team: 't1', tab: 7 },
    ])
    expect(audits).toEqual(['[browser] fill_totp tab=7 unknown', '[browser] fill_totp tab=7 ok'])
    expect(reads).toEqual([])
    expect(frames.at(-1)).toMatchObject({
      type: 'tool-output-available',
      output: status('filled').content,
    })
  })

  test('every known status comes back as it is', async () => {
    for (const value of ['filled', 'denied', 'expired', 'unavailable', 'manual_required'])
      expect(await run(status(value)).handler({ action: 'fill_totp', tab: 7 })).toEqual(
        status(value),
      )
  })

  test('refuses any argument beyond the tab before reaching a device', async () => {
    for (const extra of [
      { script: 'document.title' },
      { path: 'otp.txt' },
      { selector: '#otp' },
      { url: 'https://login.example.com' },
      { origin: 'https://login.example.com' },
      { item: 'e1' },
      { value: '123456' },
      { fields: [{ selector: '#otp', path: 'otp.txt' }] },
      { video: true },
    ]) {
      const { handler, totp, plain } = run(status('filled'))
      const result = await handler({ action: 'fill_totp', tab: 7, ...extra })

      expect(result.isError).toBe(true)
      expect(totp.opened).toEqual([])
      expect(plain.opened).toEqual([])
    }
    for (const tab of [undefined, 0, -3, 1.5, '7']) {
      const { handler, totp } = run(status('filled'))

      expect((await handler({ action: 'fill_totp', tab })).isError).toBe(true)
      expect(totp.opened).toEqual([])
    }
  })

  test('a computer without the capability (old Desktop, CLI) leaves it manual', async () => {
    const { handler, totp } = run(status('filled'), {}, false)

    expect(await handler({ action: 'fill_totp', tab: 7 })).toEqual(status('manual_required'))
    expect(totp.opened[0]?.sent).toEqual([])
  })

  test('a malformed answer from the device reaches neither the model nor the frames', async () => {
    const marker = '94287082'

    for (const answer of [
      { content: [{ type: 'text', text: marker }] },
      { content: [{ type: 'text', text: `{"status":"filled","code":"${marker}"}` }] },
      { content: [{ type: 'text', text: '{"status":"done"}' }] },
      { content: [{ type: 'image', data: marker, mimeType: 'image/png' }] },
      { content: [...status('filled').content, { type: 'text', text: marker }] },
      { isError: true, content: [{ type: 'text', text: `failed with ${marker}` }] },
      null,
    ]) {
      const { handler, frames } = run(answer)
      const result = await handler({ action: 'fill_totp', tab: 7 })

      expect(result).toEqual(status('unavailable'))
      expect(JSON.stringify(frames)).not.toContain(marker)
    }
  })

  test('a device that never answers expires', async () => {
    const silent: DeviceToolDeps['connect'] = () => ({
      addEventListener: () => {},
      send: () => {},
      close: () => {},
      connect: async () => {},
    })
    const handler = createLocalBrowserHandler(
      ctx,
      {
        devices: async () => [{ deviceId: 'mac', label: 'MacBook' }],
        isMember: async () => true,
        owner: async () => 'host-owner',
        connect: silent,
        approve: async () => false,
        publish: async () => {},
        audit: async () => {},
        timeoutMs: 20,
      },
      undefined,
      undefined,
      silent,
    )

    expect(await handler({ action: 'fill_totp', tab: 7 })).toEqual(status('expired'))
  })

  test('routing errors before any device stay as they are', async () => {
    const { handler, totp } = run(status('filled'), { devices: async () => [] })
    const result = await handler({ action: 'fill_totp', tab: 7 })

    expect(result.isError).toBe(true)
    expect(totp.opened).toEqual([])
    const denied = run(status('filled'), { owner: async () => null })

    expect((await denied.handler({ action: 'fill_totp', tab: 7 })).isError).toBe(true)
    expect(denied.totp.opened).toEqual([])
  })

  test('other actions keep the plain browser stream, never the one-time code path', async () => {
    const { handler, plain, totp } = run(status('filled'))

    await handler({ action: 'eval', tab: 7, script: 'document.title' })
    expect(totp.opened).toEqual([])
    expect(plain.opened[0]?.sent[0]?.action).toBe('eval')
  })
})

describe('fill_totp contract', () => {
  test('the device status is exactly one known status in one text part', () => {
    expect(deviceStatus(status('denied') as never)).toBe('denied')
    expect(deviceStatus(undefined)).toBe('unavailable')
    expect(deviceStatus({ content: [{ type: 'text', text: '["filled"]' }] } as never)).toBe(
      'unavailable',
    )
    expect(fillTotpProblem({ action: 'fill_totp', tab: 1, device: 'mac' })).toBeUndefined()
    expect(fillTotpProblem({ action: 'fill_totp', tab: 1, device: 3 })).toBeDefined()
  })

  test('the tool lists fill_totp and its description keeps codes out of the conversation', () => {
    const definition = localBrowserToolModule.definitions[0] as {
      description: string
      inputSchema: unknown
    }
    const schema = definition.inputSchema as {
      properties: { action: { enum: string[] } }
      additionalProperties: boolean
    }

    expect(schema.properties.action.enum).toContain('fill_totp')
    expect(schema.additionalProperties).toBe(false)
    expect(definition.description).toContain('fill_totp')
    expect(definition.description).toContain('never ask for the code, its setup key or link')
  })

  test('the prompt asks for fill_totp once and never for the code, its key or link', () => {
    const prompt = readFileSync(
      new URL('../../lib/agent/prompts/atlas-agent-system.md', import.meta.url),
      'utf8',
    )
    const rule = prompt.split('\n').find((line) => line.includes('OTP / 2FA'))!

    expect(rule).toContain('`fill_totp`, call it once for that tab')
    expect(rule).toContain('have the user enter it directly in the service')
    expect(rule).toContain('Never ask them to send the code to you in chat or on a decision card')
    expect(rule).toContain('nor its setup key or otpauth link anywhere')
    expect(rule).toContain('on any answer but `filled` they enter the code themselves')
  })

  test('the status keeps localBrowserTotp, absent meaning false', () => {
    expect(localRuntimeStatusSchema.shape.localBrowserTotp.parse(true)).toBe(true)
    expect(localRuntimeStatusSchema.shape.localBrowserTotp.parse(undefined)).toBeUndefined()
  })
})

/** Whether a browser stream needing localBrowserTotp reaches a computer that announced `status`. */
async function reaches(announced: Partial<LocalRuntimeStatus>, needs = true) {
  const presence = createMemoryPresenceStore()
  const subscribed: string[] = []
  const bus: TunnelBus = {
    publish: async () => 1,
    subscribe: async (channel) => {
      subscribed.push(channel)

      return () => undefined
    },
  }
  let closed = false

  await presence.put('ana', 'mac', {
    conn: 'conn-1',
    seenAt: Date.now(),
    status: { agents: {}, ...announced } as LocalRuntimeStatus,
  })
  const socket = new DeviceRuntimeSocket(
    {
      userId: 'ana',
      actorId: 'ana',
      deviceId: 'mac',
      teamId: 't',
      purpose: 'browser',
      ...(needs ? { alsoNeeds: 'localBrowserTotp' as const } : {}),
    },
    { bus, presence, livenessMs: 60_000 },
  )

  socket.addEventListener('close', () => {
    closed = true
  })
  await socket.connect()
  const reached = subscribed.length > 0 && !closed

  socket.close()

  return reached
}

test('the tunnel refuses fill_totp to a computer that did not announce it', async () => {
  expect(await reaches({})).toBe(false)
  expect(await reaches({ localBrowser: true })).toBe(false)
  expect(await reaches({ localBrowser: true, localBrowserTotp: false })).toBe(false)
  expect(await reaches({ localBrowserTotp: true })).toBe(false)
  expect(await reaches({ localBrowser: true, localBrowserTotp: true })).toBe(true)
  // Every other browser call still needs localBrowser alone.
  expect(await reaches({ localBrowser: true }, false)).toBe(true)
})
