// The Opaque tunnel to the bot's computer (MEP-396): frames are JSON strings
// carrying sealed packets the server never interprets, so nothing here reads
// past { t: 'private', room, packet }.
import { tunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { DeviceRuntimeSocket } from '@/lib/agent/devices/local-runtime/socket'

import type { DeviceRuntimeSocketDeps } from '@/lib/agent/devices/local-runtime/socket'

export type PrivateFrame = { t: 'private'; room: string; packet?: string }

export type PrivateSocketDeps = {
  runtime?: DeviceRuntimeSocketDeps
  /** How long one request waits for the host's answer, in milliseconds. */
  timeoutMs?: number
}

export type PrivateSocket = {
  send: (frame: PrivateFrame) => void
  waitForPacket: (room: string, timeoutMs?: number) => Promise<string>
  close: () => void
}

const DEFAULT_TIMEOUT_MS = 30_000

function socketFor(
  ownerId: string,
  teamId: string,
  hostDeviceId: string,
  deps: PrivateSocketDeps,
): DeviceRuntimeSocket {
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
  const waiters = new Set<(packet: string) => void>()

  socket.addEventListener('message', (event) => {
    let frame: PrivateFrame

    try {
      frame = JSON.parse(String(event.data)) as PrivateFrame
    } catch {
      return
    }
    if (frame.t !== 'private' || typeof frame.packet !== 'string') return
    for (const done of [...waiters]) {
      waiters.delete(done)
      done(frame.packet)
    }
  })

  return {
    send: (frame) => socket.send(JSON.stringify(frame)),
    waitForPacket: (room, timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS) =>
      new Promise((resolve, reject) => {
        const done = (packet: string) => {
          clearTimeout(timer)
          resolve(packet)
        }
        const timer = setTimeout(() => {
          waiters.delete(done)
          reject(new Error(`No answer from the bot's computer for room ${room}`))
        }, timeoutMs)

        waiters.add(done)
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
    const answer = socket.waitForPacket(room)

    socket.send({ t: 'private', room, packet })

    return await answer
  } finally {
    socket.close()
  }
}
