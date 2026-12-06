// The Mac's side of a device app call (MEP-194): one `deviceApps` stream through the computer's
// tunnel, one `call` frame out and one `result` back. A Desktop that does not know the stream
// closes it, which reads as unsupported. A write sent but never answered is `unconfirmed`, and so
// is a write whose answer cannot be used because the turn, team or grant ended meanwhile.
import { tunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { DeviceRuntimeSocket } from '@/lib/agent/devices/local-runtime/socket'

import { ENDED, ENDED_UNSENT, parseDeviceAppResult, refusal } from './transport'
import { unknownOutcome } from './writes'

import type {
  DeviceAppCall,
  DeviceAppResult,
  DeviceAppStillValid,
  DeviceAppsTransport,
  DeviceAppTarget,
} from './transport'
import type { DeviceRuntimeSocketDeps } from '@/lib/agent/devices/local-runtime/socket'

/** The helper's own limit on the Mac is 30 s; this leaves room for the tunnel. */
export const MAC_CALL_MS = 40_000

export type MacTransportDeps = DeviceRuntimeSocketDeps & { timeoutMs: number }

const OFFLINE = refusal(
  'device_offline',
  'This Mac is not reachable now. Nothing was read or changed.',
)
const NOT_SENT = refusal('failed', 'The call could not be sent to the Mac. Nothing was changed.')
const OLD_DESKTOP = refusal(
  'unsupported',
  'This Mac does not answer device apps; Mexerica may need an update.',
)

/**
 * One call over one stream. The turn, team and grant are checked again once the stream is open,
 * right before the frame goes out. The first result frame decides the outcome: the stream closing
 * or the time running out while that answer is being checked no longer changes it.
 */
function callOverTunnel(
  deps: MacTransportDeps,
  { userId, teamId, deviceId }: DeviceAppTarget,
  call: DeviceAppCall,
  still: DeviceAppStillValid,
): Promise<DeviceAppResult> {
  const socket = new DeviceRuntimeSocket(
    { userId, actorId: userId, teamId, deviceId, purpose: 'deviceApps' },
    deps,
  )
  const frame = JSON.stringify({
    t: 'call',
    v: 1,
    id: call.id,
    app: call.app,
    op: call.op,
    args: call.args,
  })
  let opened = false
  let sent = false
  let settled = false
  let answer: DeviceAppResult | undefined
  const done = Promise.withResolvers<DeviceAppResult>()
  const finish = (result: DeviceAppResult) => {
    settled = true
    done.resolve(result)
    clearTimeout(timer)
    socket.close()
  }
  /** Nothing went out: after the stream opened, the call was not sent; before, `before`. */
  const unsent = (before: DeviceAppResult) => (opened ? NOT_SENT : before)
  const timer = setTimeout(() => {
    if (!answer)
      finish(sent ? unknownOutcome(call, 'The Mac did not answer in time.') : unsent(OFFLINE))
  }, deps.timeoutMs)
  const use = async (result: DeviceAppResult) => {
    const valid = await still().catch(() => false)

    finish(valid ? result : unknownOutcome(call, ENDED))
  }

  const send = async () => {
    opened = true
    const valid = await still().catch(() => false)

    if (settled) return
    if (!valid) {
      finish(ENDED_UNSENT)

      return
    }
    sent = true
    try {
      socket.send(frame)
    } catch {
      sent = false
      finish(NOT_SENT)
    }
  }

  socket.addEventListener('open', () => void send())
  socket.addEventListener('message', (event) => {
    if (answer) return
    let parsed: unknown

    try {
      parsed = JSON.parse(String(event.data))
    } catch {
      return
    }
    answer = parseDeviceAppResult(parsed, call.id)
    void use(answer)
  })
  socket.addEventListener('close', () => {
    if (answer) return
    finish(
      sent
        ? unknownOutcome(call, 'The Mac closed the call before answering.')
        : unsent(OLD_DESKTOP),
    )
  })
  void socket.connect()

  return done.promise
}

export function macTransport(overrides: Partial<MacTransportDeps> = {}): DeviceAppsTransport {
  const deps: MacTransportDeps = {
    bus: overrides.bus ?? tunnelBus(),
    presence: overrides.presence ?? runtimePresenceStore(),
    timeoutMs: overrides.timeoutMs ?? MAC_CALL_MS,
    ...(overrides.livenessMs ? { livenessMs: overrides.livenessMs } : {}),
  }

  return {
    call: async (target, call, still = () => Promise.resolve(true)) => {
      if (!(await deps.presence.get(target.userId, target.deviceId).catch(() => null)))
        return OFFLINE

      return await callOverTunnel(deps, target, call, still)
    },
  }
}
