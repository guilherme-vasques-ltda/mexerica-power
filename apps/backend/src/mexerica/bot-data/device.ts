// The computer that keeps a person's Bot records (MEP-825): which one, and one request to it.
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { tunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { DeviceRuntimeSocket } from '@/lib/agent/devices/local-runtime/socket'
import { listAgentDevicesForUser } from '@/lib/agent/devices/store'

const WAIT_MS = 20_000

export type Computer = { deviceId: string; label: string }
export type BotDataRequest = {
  owner: string
  scope: { team: string; bot: string; botName: string; conversation: string; turn: string }
  request: Record<string, unknown>
}
export type BotDataAnswer = { result: unknown } | { error: string }

/** The person's own computers that are on and keep records; never a Box, which others can use. */
export async function recordComputers(userId: string): Promise<Computer[]> {
  const devices = (await listAgentDevicesForUser(userId)).filter((device) => !device.box)
  const ready = await Promise.all(
    devices.map(
      async ({ deviceId }) =>
        (await runtimePresenceStore().get(userId, deviceId))?.status?.botDataDevice === true,
    ),
  )

  return devices.filter((_, i) => ready[i]).map(({ deviceId, label }) => ({ deviceId, label }))
}

/** The computer a Bot runs on, when that is one of its owner's. */
export function computerOfRuntime(userId: string, runtimeId?: string) {
  const ref = runtimeId ? parseLocalRuntimeId(runtimeId) : undefined

  return ref?.userId === userId ? ref.deviceId : undefined
}

/** One request to that computer; null when it went away or did not answer. */
export function askComputer(
  deviceId: string,
  teamId: string,
  message: BotDataRequest,
): Promise<BotDataAnswer | null> {
  const { owner } = message
  const socket = new DeviceRuntimeSocket(
    { userId: owner, actorId: owner, deviceId, teamId, purpose: 'botData' },
    { bus: tunnelBus(), presence: runtimePresenceStore() },
  )

  return new Promise((resolve) => {
    const finish = (answer: BotDataAnswer | null) => {
      clearTimeout(timer)
      resolve(answer)
      socket.close()
    }
    const timer = setTimeout(() => finish(null), WAIT_MS)

    socket.addEventListener('open', () => socket.send(JSON.stringify(message)))
    socket.addEventListener('close', () => finish(null))
    socket.addEventListener('message', ({ data }) => {
      try {
        const answer = JSON.parse(String(data)) as BotDataAnswer

        finish(answer && typeof answer === 'object' ? answer : null)
      } catch {
        finish(null)
      }
    })
    void Promise.resolve(socket.connect()).catch(() => finish(null))
  })
}
