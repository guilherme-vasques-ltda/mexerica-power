// The Mac's side of a device app call (MEP-194): one `deviceApps` stream through the computer's
// tunnel, one `call` frame out and one `result` back. A stream closed before it opens reads as
// offline, or as unsupported when the computer refuses the stream itself. A write goes out as
// version 2, which a Desktop from before idempotency keys refuses unread, and every Notes call as
// version 3, which a Desktop from before its Notes rules refuses unread. A write sent but never
// answered is `unconfirmed`, and so is a write whose answer cannot be used because the turn, team
// or grant ended meanwhile.
import { randomUUID } from 'node:crypto'

import { tunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import {
  DeviceRuntimeSocket,
  UNSUPPORTED_CLOSE_CODE,
} from '@/lib/agent/devices/local-runtime/socket'

import { ENDED, ENDED_UNSENT, isDeviceAppResult, parseDeviceAppResult, refusal } from './transport'
import { isWrite, unknownOutcome } from './writes'

import type {
  DeviceAppCall,
  DeviceAppResult,
  DeviceAppStillValid,
  DeviceAppsTransport,
  DeviceAppTarget,
} from './transport'
import type { MacSubject } from './writes'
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
const WRITES_NEED_UPDATE = refusal(
  'unsupported',
  'Mexerica on this Mac needs an update to change this. Nothing was changed.',
)
const NOTES_NEED_UPDATE = refusal(
  'unsupported',
  'Mexerica on this Mac needs an update to use Notes. Nothing was read or changed.',
)
/** A write's call frame; a Desktop that knows only version 1 does not run it. */
const WRITE_VERSION = 2
/** A Notes call's frame; a Desktop from before the Notes write rules does not run it. */
const NOTES_VERSION = 3
/** What a Desktop answers to a version it does not know, before reading anything else. */
const UNKNOWN_VERSION = 'unsupported protocol version'

type MacTarget = Pick<DeviceAppTarget, 'userId' | 'teamId' | 'deviceId'>
type MacCall = Omit<DeviceAppCall, 'app'> & { app: MacSubject }

/** The version a call goes out as: a Notes call as 3, any other write as 2, a read as 1. */
function versionOf(call: MacCall): number {
  if (call.app === 'notes') return NOTES_VERSION

  return isWrite(call.app, call.op) ? WRITE_VERSION : 1
}

/**
 * One call over one stream. The turn, team and grant are checked again once the stream is open,
 * right before the frame goes out. The first result frame decides the outcome: the stream closing
 * or the time running out while that answer is being checked no longer changes it.
 */
function callOverTunnel(
  deps: MacTransportDeps,
  { userId, teamId, deviceId }: MacTarget,
  call: MacCall,
  still: DeviceAppStillValid,
): Promise<DeviceAppResult> {
  const socket = new DeviceRuntimeSocket(
    { userId, actorId: userId, teamId, deviceId, purpose: 'deviceApps' },
    deps,
  )
  const frame = JSON.stringify({
    t: 'call',
    v: versionOf(call),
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
    if (!isDeviceAppResult(parsed, call.id)) return
    answer = parseDeviceAppResult(parsed, call.id)
    if (
      !answer.ok &&
      answer.error.code === 'unsupported' &&
      answer.error.message === UNKNOWN_VERSION
    )
      finish(call.app === 'notes' ? NOTES_NEED_UPDATE : WRITES_NEED_UPDATE)
    else void use(answer)
  })
  socket.addEventListener('close', (event) => {
    if (answer) return
    const refused = event.code === UNSUPPORTED_CLOSE_CODE ? OLD_DESKTOP : OFFLINE

    finish(
      sent ? unknownOutcome(call, 'The Mac closed the call before answering.') : unsent(refused),
    )
  })
  void socket.connect()

  return done.promise
}

const withDefaults = (
  overrides: Partial<MacTransportDeps>,
  timeoutMs = MAC_CALL_MS,
): MacTransportDeps => ({
  bus: overrides.bus ?? tunnelBus(),
  presence: overrides.presence ?? runtimePresenceStore(),
  timeoutMs: overrides.timeoutMs ?? timeoutMs,
  ...(overrides.livenessMs ? { livenessMs: overrides.livenessMs } : {}),
})

/** How long the person's screen waits for a Mac to say what macOS allows there. */
const STATUS_MS = 10_000

/**
 * Asks a Mac what macOS allows Mexerica for each app, for the person's own screen and never for a
 * bot: the `status` operation reads no content and raises no prompt. Null while it is not connected.
 */
export async function askMacStatus(
  target: MacTarget,
  still: DeviceAppStillValid,
  overrides: Partial<MacTransportDeps> = {},
): Promise<DeviceAppResult | null> {
  const deps = withDefaults(overrides, STATUS_MS)

  if (!(await deps.presence.get(target.userId, target.deviceId))) return null
  const id = randomUUID()

  return await callOverTunnel(
    deps,
    target,
    { id, session: id, turn: id, app: 'calendar', op: 'status', args: {} },
    still,
  )
}

/** The Mac answers what it has every 5 s; this leaves room for a busy one and the tunnel. */
const DISK_MS = 30_000

/** What takes space on a Mac, by kind of area: sizes and ages only. Null while it is not connected. */
export async function askMacDisk(
  target: MacTarget,
  scan: number | undefined,
  still: DeviceAppStillValid,
  overrides: Partial<MacTransportDeps> = {},
): Promise<DeviceAppResult | null> {
  const deps = withDefaults(overrides, DISK_MS)

  if (!(await deps.presence.get(target.userId, target.deviceId))) return null
  const id = randomUUID()

  return await callOverTunnel(
    deps,
    target,
    {
      id,
      session: id,
      turn: id,
      app: 'storage',
      op: 'analyze',
      args: scan === undefined ? {} : { scan },
    },
    still,
  )
}

export function macTransport(overrides: Partial<MacTransportDeps> = {}): DeviceAppsTransport {
  const deps = withDefaults(overrides)

  return {
    call: async (target, call, still = () => Promise.resolve(true)) => {
      if (!(await deps.presence.get(target.userId, target.deviceId).catch(() => null)))
        return OFFLINE

      return await callOverTunnel(deps, target, call, still)
    },
  }
}
