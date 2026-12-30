// A message sent on the connection a computer still had as its pause began. The tunnel, the
// presence, the socket and the pause are the real ones; instabox and the turn are simulated.
// One second is 10 ms here: a pulse each 5 s, the tunnel cut after 15 s of silence.
/* eslint-disable @typescript-eslint/no-explicit-any -- frames are read as the computer would */
import { expect, test } from 'bun:test'

import { createLocalTunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { attachRuntimeTunnel } from '@/lib/agent/devices/local-runtime/holder'
import { createMemoryPresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { DeviceRuntimeSocket } from '@/lib/agent/devices/local-runtime/socket'
import { useObservability } from '@/lib/test/doubles/observability'

import { pausePlanBox } from './plan-pause'

import type { IdleDevice } from './store'

useObservability({ logEvent: () => {}, logError: () => {} })

const S = 10
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const device = {
  userId: 'owner',
  deviceId: 'box',
  box: { provider: 'instabox', teamId: 'team', sandboxId: 'm' },
} as IdleDevice

async function messageDuringPause(pauseSeconds: number, wakeSeconds: number) {
  const bus = createLocalTunnelBus()
  const presence = createMemoryPresenceStore()
  const waiting: any[] = []
  let asleep = false
  let closed = false
  const answer = (frame: any) => {
    if (frame.t === 'ping') tunnel.receive(JSON.stringify({ t: 'pong' }))
    if (frame.t === 'open') tunnel.receive(JSON.stringify({ t: 'opened', s: frame.s }))
  }

  const tunnel: any = await attachRuntimeTunnel(
    'owner',
    'box',
    {
      send: (frame: any) => {
        if (closed) return
        if (asleep) waiting.push(frame)
        else queueMicrotask(() => answer(frame))
      },
      close: () => {
        closed = true
      },
    },
    { bus, presence, isMember: async () => true, heartbeatMs: 5 * S, idleTimeoutMs: 15 * S },
  )

  await sleep(12 * S)
  let startedAt: Date | undefined
  let cut = false
  const sendMessage = () => {
    startedAt = new Date()
    const socket = new DeviceRuntimeSocket(
      {
        userId: 'owner',
        actorId: 'ana',
        deviceId: 'box',
        teamId: 'team',
        purpose: 'transport',
        provider: 'claude-code',
      },
      { bus, presence, livenessMs: 10 * S },
    )

    socket.addEventListener('close', () => {
      cut = true
    })
    void socket.connect()
  }
  const unusedSince = Date.now() - 11 * 60_000

  await pausePlanBox(device, {
    claim: async () => true,
    presence: async () => {
      const now = await presence.get('owner', 'box')

      return now && { ...now, usedAt: unusedSince }
    },
    forget: (_device, conn) => presence.clear('owner', 'box', conn),
    work: async () => undefined,
    mark: async () => {},
    // The turn is found by when it started, also once its tunnel was cut.
    held: async (_device, since) => (startedAt && since && startedAt >= since ? 'turn' : undefined),
    pause: async () => {
      sendMessage()
      await sleep(S)
      asleep = true
      await sleep(pauseSeconds * S)
    },
    state: async () => 'suspended',
    wake: async () => {
      await sleep(wakeSeconds * S)
      asleep = false
      for (const frame of waiting.splice(0)) answer(frame)
    },
    wait: async () => {},
  })
  await sleep(20 * S)
  const result = { asleep, cut }

  tunnel.closed()

  return result
}

test('a short pause: the computer wakes and the reply goes on', async () => {
  expect(await messageDuringPause(4, 1)).toEqual({ asleep: false, cut: false })
})

test('a slower wake does not cut the reply', async () => {
  expect(await messageDuringPause(7, 5)).toEqual({ asleep: false, cut: false })
})

test('a pause that outlives the tunnel does not leave it asleep with the message', async () => {
  expect((await messageDuringPause(25, 5)).asleep).toBe(false)
})
