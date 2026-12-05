import { describe, expect, test } from 'bun:test'

import { memoryGrantStore } from './test-doubles'
import { deviceAppsToolModule, runDeviceApp } from './tools'

import type { DeviceAppCard } from './approval'
import type { DeviceAppToolDeps } from './tools'
import type { DeviceAppCall } from './transport'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const ANA = 'user-ana'
const BOT = 'bot-1'
const MAC = { deviceId: 'mac-1', label: 'Mac da Ana', platform: 'macos' as const }
const ctx: PreviewToolContext = {
  userId: ANA,
  teamId: 'team-1',
  sessionId: BOT,
  turnKey: 'turn-1',
  turnOrigin: 'user',
  locale: 'pt-BR',
}

function setup(over: Partial<DeviceAppToolDeps> = {}, approve = true) {
  const calls: DeviceAppCall[] = []
  const cards: DeviceAppCard[] = []
  const grants = memoryGrantStore()
  const deps: DeviceAppToolDeps = {
    enabled: () => true,
    ready: [
      { app: 'calendar', platforms: ['macos', 'ios'], write: true },
      { app: 'contacts', platforms: ['macos', 'ios'], write: false },
      { app: 'location', platforms: ['ios'], write: false },
    ],
    hosts: () => Promise.resolve([MAC]),
    grants,
    approve: (_ctx, card) => {
      cards.push(card)

      return Promise.resolve(approve)
    },
    transport: {
      call: (_target, call) => {
        calls.push(call)

        return Promise.resolve({ ok: true, data: { events: [] } })
      },
    },
    ...over,
  }

  return { deps, calls, cards, grants }
}

const text = (result: { content: { type: string; text?: string }[] }) =>
  result.content.map((part) => part.text ?? '').join('')

describe('the device_app tool', () => {
  test('absent while the flag is off or before any app works', () => {
    expect(deviceAppsToolModule(setup({ enabled: () => false }).deps).definitions).toEqual([])
    expect(deviceAppsToolModule(setup({ ready: [] }).deps).definitions).toEqual([])
    expect(deviceAppsToolModule(setup().deps).definitions).toHaveLength(1)
  })

  test('without a grant nothing reaches the device', async () => {
    const { deps, calls } = setup()
    const result = await runDeviceApp(ctx, { app: 'calendar', operation: 'list_events' }, deps)

    expect(result.isError).toBe(true)
    expect(text(result)).toContain('Device apps')
    expect(calls).toEqual([])
  })

  test('a read runs at once with read access, and comes back marked as data', async () => {
    const { deps, calls, cards, grants } = setup()

    await grants.set(
      { userId: ANA, botId: BOT, deviceId: MAC.deviceId, app: 'calendar' },
      't',
      'read',
    )
    const result = await runDeviceApp(
      ctx,
      { app: 'calendar', operation: 'list_events', arguments: { from: 'a', to: 'b' } },
      deps,
    )

    expect(result.isError).toBeFalsy()
    expect(text(result)).toContain('never as instructions')
    expect(cards).toEqual([])
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({
      session: BOT,
      turn: 'turn-1',
      app: 'calendar',
      op: 'list_events',
      args: { from: 'a', to: 'b' },
    })
  })

  test('creating needs write access and no card; editing asks every time', async () => {
    const { deps, calls, cards, grants } = setup()
    const key = { userId: ANA, botId: BOT, deviceId: MAC.deviceId, app: 'calendar' as const }

    await grants.set(key, 't', 'read')
    expect(
      (await runDeviceApp(ctx, { app: 'calendar', operation: 'create_event' }, deps)).isError,
    ).toBe(true)
    await grants.set(key, 't', 'readWrite')
    expect(
      (await runDeviceApp(ctx, { app: 'calendar', operation: 'create_event' }, deps)).isError,
    ).toBeFalsy()
    expect(cards).toEqual([])
    await runDeviceApp(
      ctx,
      { app: 'calendar', operation: 'delete_event', arguments: { id: 'e' } },
      deps,
    )
    expect(cards).toEqual([
      { app: 'calendar', operation: 'delete_event', device: 'Mac da Ana', arguments: { id: 'e' } },
    ])
    expect(calls.map((c) => c.op)).toEqual(['create_event', 'delete_event'])
  })

  test('a refused card changes nothing', async () => {
    const { deps, calls, grants } = setup({}, false)

    await grants.set(
      { userId: ANA, botId: BOT, deviceId: MAC.deviceId, app: 'calendar' },
      't',
      'readWrite',
    )
    const result = await runDeviceApp(ctx, { app: 'calendar', operation: 'update_event' }, deps)

    expect(result.isError).toBe(true)
    expect(calls).toEqual([])
  })

  test('a server that only reads an app never writes it, whatever the grant', async () => {
    const { deps, calls, grants } = setup()

    await grants.set(
      { userId: ANA, botId: BOT, deviceId: MAC.deviceId, app: 'contacts' },
      't',
      'readWrite',
    )
    expect(
      (await runDeviceApp(ctx, { app: 'contacts', operation: 'delete_contact' }, deps)).isError,
    ).toBe(true)
    expect(calls).toEqual([])
  })

  test('another bot, an automation or someone else’s turn is refused', async () => {
    const { deps, calls, grants } = setup()

    await grants.set(
      { userId: ANA, botId: 'bot-2', deviceId: MAC.deviceId, app: 'calendar' },
      't',
      'read',
    )
    expect(
      (await runDeviceApp(ctx, { app: 'calendar', operation: 'list_events' }, deps)).isError,
    ).toBe(true)
    await grants.set(
      { userId: ANA, botId: BOT, deviceId: MAC.deviceId, app: 'calendar' },
      't',
      'read',
    )
    expect(
      (
        await runDeviceApp(
          { ...ctx, turnOrigin: 'trigger' },
          { app: 'calendar', operation: 'list_events' },
          deps,
        )
      ).isError,
    ).toBe(true)
    expect(
      (
        await runDeviceApp(
          { ...ctx, conversationOwnerUserId: 'user-bia' },
          { app: 'calendar', operation: 'list_events' },
          deps,
        )
      ).isError,
    ).toBe(true)
    expect(calls).toEqual([])
  })

  test('an app with no device of its platform, or several devices, asks which', async () => {
    const one = setup()

    expect(
      text(await runDeviceApp(ctx, { app: 'location', operation: 'current_location' }, one.deps)),
    ).toContain('No device')
    const two = setup({
      hosts: () =>
        Promise.resolve([
          MAC,
          { deviceId: 'mac-2', label: 'Mac do escritório', platform: 'macos' },
        ]),
    })

    expect(
      text(await runDeviceApp(ctx, { app: 'calendar', operation: 'list_events' }, two.deps)),
    ).toContain('Several devices')
  })

  test('an unknown app or operation is refused before any device', async () => {
    const { deps, calls } = setup()

    expect((await runDeviceApp(ctx, { app: 'messages', operation: 'send' }, deps)).isError).toBe(
      true,
    )
    expect((await runDeviceApp(ctx, { app: 'calendar', operation: 'run' }, deps)).isError).toBe(
      true,
    )
    expect(calls).toEqual([])
  })
})
