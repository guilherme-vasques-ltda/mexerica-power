// The Mac's side of a device app call (MEP-194): one `deviceApps` stream through the computer's
// tunnel, one `call` frame out and one `result` back. A Desktop that does not know the stream
// closes it, which reads as unsupported. A write sent but never answered is `unconfirmed`.
import { tunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { DeviceRuntimeSocket } from '@/lib/agent/devices/local-runtime/socket'

import { parseDeviceAppResult } from './transport'
import { isWrite, UNCONFIRMED } from './writes'

import type { DeviceAppErrorCode, DeviceAppResult, DeviceAppsTransport } from './transport'
import type { DeviceRuntimeSocketDeps } from '@/lib/agent/devices/local-runtime/socket'

/** The helper's own limit on the Mac is 30 s; this leaves room for the tunnel. */
export const MAC_CALL_MS = 40_000

export type MacTransportDeps = DeviceRuntimeSocketDeps & { timeoutMs: number }

const refusal = (code: DeviceAppErrorCode, message: string): DeviceAppResult => ({
  ok: false,
  error: { code, message },
})

const OFFLINE = refusal(
  'device_offline',
  'This Mac is not reachable now. Nothing was read or changed.',
)
const ENDED =
  'This turn, the person’s team or the permission ended meanwhile, so the Mac’s answer was not used.'

export function macTransport(overrides: Partial<MacTransportDeps> = {}): DeviceAppsTransport {
  const deps: MacTransportDeps = {
    bus: overrides.bus ?? tunnelBus(),
    presence: overrides.presence ?? runtimePresenceStore(),
    timeoutMs: overrides.timeoutMs ?? MAC_CALL_MS,
    ...(overrides.livenessMs ? { livenessMs: overrides.livenessMs } : {}),
  }

  return {
    call: async ({ userId, teamId, deviceId }, call, still = () => Promise.resolve(true)) => {
      if (!(await deps.presence.get(userId, deviceId))) return OFFLINE

      return await new Promise<DeviceAppResult>((resolve) => {
        const write = isWrite(call.app, call.op)
        const socket = new DeviceRuntimeSocket(
          { userId, actorId: userId, teamId, deviceId, purpose: 'deviceApps' },
          deps,
        )
        let sent = false
        let settled = false
        const lost = (message: string) => {
          if (!sent) return OFFLINE

          return write ? refusal('unconfirmed', UNCONFIRMED) : refusal('failed', message)
        }
        const finish = (result: DeviceAppResult) => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          socket.close()
          resolve(result)
        }
        const answered = async (result: DeviceAppResult) => {
          finish((await still()) ? result : refusal('failed', ENDED))
        }
        const timer = setTimeout(() => {
          finish(lost('The Mac did not answer in time.'))
        }, deps.timeoutMs)

        socket.addEventListener('open', () => {
          socket.send(
            JSON.stringify({
              t: 'call',
              v: 1,
              id: call.id,
              app: call.app,
              op: call.op,
              args: call.args,
            }),
          )
          sent = true
        })
        socket.addEventListener('message', (event) => {
          let frame: unknown

          try {
            frame = JSON.parse(String(event.data))
          } catch {
            return
          }
          void answered(parseDeviceAppResult(frame, call.id))
        })
        socket.addEventListener('close', () => {
          finish(
            sent
              ? lost('The Mac closed the call before answering.')
              : refusal(
                  'unsupported',
                  'This Mac does not answer device apps; Mexerica may need an update.',
                ),
          )
        })
        void socket.connect()
      })
    },
  }
}
