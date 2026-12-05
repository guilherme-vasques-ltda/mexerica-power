import { expect, test } from 'bun:test'

import { createLocalTunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { attachRuntimeTunnel } from '@/lib/agent/devices/local-runtime/holder'
import { createMemoryPresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { DeviceRuntimeSocket } from '@/lib/agent/devices/local-runtime/socket'

import type { BackendFrame } from '@/lib/agent/devices/local-runtime/protocol'

const target = { userId: 'owner', actorId: 'owner', deviceId: 'mac', teamId: 'team' }
const wait = () => new Promise((resolve) => setTimeout(resolve, 5))

async function computer() {
  const bus = createLocalTunnelBus()
  const presence = createMemoryPresenceStore()
  const frames: BackendFrame[] = []
  const tunnel = await attachRuntimeTunnel(
    'owner',
    'mac',
    { send: (frame) => frames.push(frame), close: () => null },
    { bus, presence, isMember: () => Promise.resolve(true), heartbeatMs: 60_000 },
  )

  tunnel.receive(JSON.stringify({ t: 'status', status: { agents: {} } }))
  tunnel.receive(JSON.stringify({ t: 'pong' }))
  await wait()

  return { bus, presence, frames, tunnel }
}

test('a deviceApps stream opens on the computer and carries one call and its result', async () => {
  const { bus, presence, frames, tunnel } = await computer()
  const socket = new DeviceRuntimeSocket({ ...target, purpose: 'deviceApps' }, { bus, presence })
  const received: string[] = []

  socket.addEventListener('message', (event) => received.push(String(event.data)))
  try {
    await socket.connect()
    await wait()
    const open = frames.find((frame) => frame.t === 'open')

    expect(open).toMatchObject({ t: 'open', purpose: 'deviceApps' })
    const s = (open as { s: string }).s

    tunnel.receive(JSON.stringify({ t: 'opened', s }))
    await wait()
    socket.send(JSON.stringify({ t: 'call', v: 1, id: 'c1', op: 'status' }))
    await wait()
    expect(frames).toContainEqual({ t: 'data', s, d: expect.stringContaining('"op":"status"') })
    const result = { t: 'result', v: 1, id: 'c1', ok: true, data: { apps: {} } }

    tunnel.receive(JSON.stringify({ t: 'data', s, d: JSON.stringify(result) }))
    await wait()
    expect(received.map((data): unknown => JSON.parse(data))).toEqual([result])
  } finally {
    socket.close()
    tunnel.closed()
  }
})

test('a Desktop that does not know deviceApps closes the stream, which the caller reads as unsupported', async () => {
  const { bus, presence, frames, tunnel } = await computer()
  const socket = new DeviceRuntimeSocket({ ...target, purpose: 'deviceApps' }, { bus, presence })
  let closed = false

  socket.addEventListener('close', () => {
    closed = true
  })
  try {
    await socket.connect()
    await wait()
    const open = frames.find((frame) => frame.t === 'open') as { s: string }

    tunnel.receive(
      JSON.stringify({ t: 'close', s: open.s, reason: 'The local runtime is not running' }),
    )
    await wait()
    expect(closed).toBe(true)
  } finally {
    socket.close()
    tunnel.closed()
  }
})
