// The Opaque tunnel to the bot's computer (MEP-396): frames are JSON strings
// carrying sealed packets the server never interprets, so nothing here reads
// past { t: 'private', room, packet }.
import { tunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { DeviceRuntimeSocket } from '@/lib/agent/devices/local-runtime/socket'

import type { DeviceRuntimeSocketDeps } from '@/lib/agent/devices/local-runtime/socket'

export type PrivateFrame = { t: 'private'; room: string; packet?: string }

/** The part of a tunnel stream this file uses; DeviceRuntimeSocket in production. */
export type PrivateTunnelSocket = {
  addEventListener(type: string, listener: (event: { data?: unknown }) => void): void
  send(data: string): void
  close(): void
  connect(): Promise<void>
}

export type PrivateSocketDeps = {
  runtime?: DeviceRuntimeSocketDeps
  /** Opens the stream; a test hands in its own. */
  open?: (ownerId: string, teamId: string, hostDeviceId: string) => PrivateTunnelSocket
  /** How long one request waits for the host's answer, in milliseconds. */
  timeoutMs?: number
}

export type PrivateSocket = {
  /** Resolves once the computer took the stream; rejects when it is off or cannot take it. */
  opened: Promise<void>
  send: (frame: PrivateFrame) => void
  waitForPacket: (room: string, timeoutMs?: number) => Promise<string>
  close: () => void
}

// The bot's computer gives its agent five minutes (private-room-device.ts); the
// wait here is a little longer so its answer is not cut short.
const DEFAULT_TIMEOUT_MS = 310_000

export class PrivateHostOffline extends Error {
  constructor() {
    super("The bot's computer did not answer")
  }
}

function socketFor(
  ownerId: string,
  teamId: string,
  hostDeviceId: string,
  deps: PrivateSocketDeps,
): PrivateTunnelSocket {
  if (deps.open) return deps.open(ownerId, teamId, hostDeviceId)

  return new DeviceRuntimeSocket(
    { userId: ownerId, actorId: ownerId, deviceId: hostDeviceId, teamId, purpose: 'private' },
    deps.runtime ?? { bus: tunnelBus(), presence: runtimePresenceStore() },
  )
}

/**
 * Opens one stream to the bot's computer, as its owner: it reaches only that
 * owner's computer and the host capability (`privateRoomHost`) gates it.
 * Frames go out verbatim; only a frame naming the same room is an answer.
 */
export function openPrivateRoomSocket(
  ownerId: string,
  teamId: string,
  hostDeviceId: string,
  deps: PrivateSocketDeps = {},
): PrivateSocket {
  const socket = socketFor(ownerId, teamId, hostDeviceId, deps)
  const waiters = new Map<string, Set<{ done: (packet: string) => void; fail: () => void }>>()
  let closed = false
  const opened = new Promise<void>((resolve, reject) => {
    socket.addEventListener('open', () => resolve())
    socket.addEventListener('close', () => {
      closed = true
      reject(new PrivateHostOffline())
      for (const set of waiters.values()) for (const waiter of set) waiter.fail()
      waiters.clear()
    })
  })

  opened.catch(() => undefined)
  socket.addEventListener('message', (event) => {
    let frame: PrivateFrame

    try {
      frame = JSON.parse(String(event.data)) as PrivateFrame
    } catch {
      return
    }
    if (frame.t !== 'private' || typeof frame.packet !== 'string') return
    const set = waiters.get(frame.room)

    if (!set) return
    waiters.delete(frame.room)
    for (const waiter of set) waiter.done(frame.packet)
  })
  void socket.connect().catch(() => socket.close())

  return {
    opened,
    send: (frame) => socket.send(JSON.stringify(frame)),
    waitForPacket: (room, timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS) =>
      new Promise((resolve, reject) => {
        if (closed) return reject(new PrivateHostOffline())
        const set = waiters.get(room) ?? new Set()
        const waiter = {
          done: (packet: string) => {
            clearTimeout(timer)
            resolve(packet)
          },
          fail: () => {
            clearTimeout(timer)
            reject(new PrivateHostOffline())
          },
        }
        const timer = setTimeout(() => {
          set.delete(waiter)
          reject(new PrivateHostOffline())
        }, timeoutMs)

        set.add(waiter)
        waiters.set(room, set)
      }),
    close: () => socket.close(),
  }
}

/** Sends one sealed packet to the host and waits for its sealed answer. */
export async function dispatchPrivatePacket(
  ownerId: string,
  teamId: string,
  hostDeviceId: string,
  room: string,
  packet: string,
  deps: PrivateSocketDeps = {},
): Promise<string> {
  const socket = openPrivateRoomSocket(ownerId, teamId, hostDeviceId, deps)

  try {
    await socket.opened
    const answer = socket.waitForPacket(room)

    socket.send({ t: 'private', room, packet })

    return await answer
  } finally {
    socket.close()
  }
}
