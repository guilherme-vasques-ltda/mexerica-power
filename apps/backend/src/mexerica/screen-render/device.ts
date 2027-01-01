// Which of the person's computers draws, and one screen's round trip through its tunnel. Only
// their own computers, never a Box; the screen's HTML goes there and nothing is read from it.
import { z } from 'zod'

import { tunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { DeviceRuntimeSocket } from '@/lib/agent/devices/local-runtime/socket'
import { listAgentDevicesForUser } from '@/lib/agent/devices/store'

/** `off`: no computer of theirs is connected; `outdated`: connected, but its app cannot draw. */
export type DrawingHosts = { ready: string[]; state: 'ready' | 'outdated' | 'off' }

export type ScreenSize = { width: number; height: number }

const warning = z.object({
  /** Any kind: an app one version ahead may name one this server does not know. */
  tipo: z
    .string()
    .max(40)
    .regex(/^[a-z_]+$/u),
  fonte: z.string().max(100).optional(),
  trecho: z.string().max(100),
})
const answer = z.union([
  z.object({
    t: z.literal('result'),
    png: z.string().min(1),
    /** The small JPEG the Agent looks at; an app one version behind sends none. */
    preview: z
      .string()
      .min(1)
      .max(1024 * 1024)
      .optional(),
    warnings: z.array(warning).max(50),
  }),
  z.object({
    t: z.literal('result'),
    error: z.enum(['invalid', 'busy', 'too_large', 'timeout', 'failed']),
  }),
])

export type DrawWarning = z.infer<typeof warning>
export type DrawAnswer =
  | { png: Buffer; preview?: string; warnings: DrawWarning[] }
  | { error: 'offline' | 'too_large' | 'timeout' | 'failed' }

export type DrawPlace = { teamId: string; userId: string; deviceId: string }

export type DrawSocket = {
  addEventListener(type: string, listener: (event: { data?: unknown }) => void): void
  send(data: string): void
  close(): void
  connect(): unknown
}

/** A little past the computer's own 30 s, so its answer arrives first. */
const WAIT_MS = 45_000

export async function drawingHosts(userId: string): Promise<DrawingHosts> {
  const devices = (await listAgentDevicesForUser(userId)).filter((device) => !device.box)
  const statuses = await Promise.all(
    devices.map(async ({ deviceId }) => ({
      deviceId,
      presence: await runtimePresenceStore().get(userId, deviceId),
    })),
  )
  const online = statuses.filter(({ presence }) => presence)
  const ready = online
    .filter(({ presence }) => presence?.status?.screenRender === true)
    .map(({ deviceId }) => deviceId)

  return { ready, state: ready.length ? 'ready' : online.length ? 'outdated' : 'off' }
}

const openSocket = (place: DrawPlace): DrawSocket =>
  new DeviceRuntimeSocket(
    { ...place, actorId: place.userId, purpose: 'render' },
    { bus: tunnelBus(), presence: runtimePresenceStore() },
  )

export function renderMessage(html: string, size: ScreenSize) {
  return JSON.stringify({ t: 'render', html, ...size })
}

export function drawOnDevice(
  place: DrawPlace,
  message: string,
  open: (place: DrawPlace) => DrawSocket = openSocket,
  waitMs = WAIT_MS,
): Promise<DrawAnswer> {
  const socket = open(place)

  return new Promise((resolve) => {
    let settled = false
    const finish = (result: DrawAnswer) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      socket.close()
      resolve(result)
    }
    const timer = setTimeout(() => finish({ error: 'timeout' }), waitMs)

    socket.addEventListener('open', () => socket.send(message))
    socket.addEventListener('close', () => finish({ error: 'offline' }))
    socket.addEventListener('message', ({ data }) => {
      let parsed

      try {
        parsed = answer.parse(JSON.parse(String(data)))
      } catch {
        return finish({ error: 'failed' })
      }
      if ('png' in parsed)
        return finish({
          png: Buffer.from(parsed.png, 'base64'),
          preview: parsed.preview,
          warnings: parsed.warnings,
        })
      finish({
        error: parsed.error === 'too_large' || parsed.error === 'timeout' ? parsed.error : 'failed',
      })
    })
    void socket.connect()
  })
}
