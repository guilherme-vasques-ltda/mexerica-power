// Pauses the computers on the teams' own instabox accounts that nobody uses (policy.ts says
// after how long). In use: data moving on the tunnel, an open terminal, an agent mid-turn,
// someone on a port it serves, or a program working. A pause keeps what runs in memory, and a
// message wakes the computer again. Which ones run is read from instabox every time, so a pause
// a restart of this server cut short is simply asked again.
import { Sandbox } from '@insforge/instabox-sdk'

import { boxBusy } from '@/lib/agent/devices/box-free-sweep'
import { pauseBox } from '@/lib/agent/devices/box-instabox'
import { boxConnection } from '@/lib/agent/devices/box-instabox-account'
import { QUICK_TIMEOUT_MS, boxesReachable } from '@/lib/agent/devices/box-instabox-client'
import { boxUpdatingSince } from '@/lib/agent/devices/box-updating'
import { isRunning } from '@/lib/agent/devices/box-vcpu'
import { runOnRunningMachine } from '@/lib/agent/devices/instabox-machines'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { logError, logEvent } from '@/lib/observability'
import { claimRun } from '@/lib/redis'

import { ACTIVITY_COMMAND, inUse } from './activity'
import { idleLimit } from './policy'
import { idleDevices, noteIdle } from './store'

import type { IdleDevice } from './store'

const SWEEP_MS = 60_000
/** The machine itself is asked only in the last minutes before a pause. */
const ASK_BEFORE_MS = 3 * 60_000
/** A new computer is still being set up until its host joins, or this long. */
const SETUP_MS = 60 * 60_000
/** Without a sweep for this long, the computer may have been paused and started since. */
const SWEEP_GAP_MS = 5 * SWEEP_MS
const ACCOUNTS_AT_ONCE = 5

export type IdleSweepDeps = {
  devices: () => Promise<IdleDevice[]>
  /** The machines running on this account, by sandbox id. */
  running: (box: IdleDevice['box']) => Promise<ReadonlySet<string>>
  usedAt: (device: IdleDevice) => Promise<number | undefined>
  busy: (device: IdleDevice) => Promise<boolean>
  /** What the machine says of its own use; undefined when it is not running after all. */
  inUse: (device: IdleDevice) => Promise<boolean | undefined>
  /** False when it stays on after all, because something needed it. */
  pause: (device: IdleDevice) => Promise<unknown>
  note: typeof noteIdle
}

export const idleSweepDeps: IdleSweepDeps = {
  devices: idleDevices,
  running: async (box) =>
    new Set(
      (await Sandbox.list(await boxConnection(box, QUICK_TIMEOUT_MS))).flatMap((machine) =>
        isRunning(machine.state) ? [machine.sandboxId] : [],
      ),
    ),
  usedAt: async ({ userId, deviceId }) =>
    (await runtimePresenceStore().get(userId, deviceId))?.usedAt,
  busy: ({ box, userId, deviceId }) => boxBusy(box.teamId, userId, deviceId),
  inUse: async ({ box }) => {
    const output = await runOnRunningMachine(
      await boxConnection(box, QUICK_TIMEOUT_MS),
      box.sandboxId,
      ACTIVITY_COMMAND,
      {},
    )

    return output === undefined ? undefined : inUse(output)
  },
  pause: ({ userId, deviceId }) => pauseBox(userId, deviceId),
  note: noteIdle,
}

/** When it was last used. One whose host is not connected counts from when that was noticed. */
async function lastUse(device: IdleDevice, now: number, deps: IdleSweepDeps): Promise<number> {
  const { box } = device
  const usedAt = await deps.usedAt(device)
  const served = box.servedAt?.getTime() ?? 0

  if (usedAt !== undefined) {
    if (box.unseen) await deps.note(device, { unseen: undefined })

    return Math.max(usedAt, served)
  }
  const going = box.unseen && now - box.unseen.checkedAt.getTime() < SWEEP_GAP_MS
  const since = going && box.unseen ? box.unseen.since : new Date(now)

  await deps.note(device, { unseen: { since, checkedAt: new Date(now) } })

  return Math.max(since.getTime(), served)
}

async function check(
  device: IdleDevice,
  now: number,
  deps: IdleSweepDeps,
  limit: number | null,
): Promise<void> {
  if (limit === null || boxUpdatingSince(device, now)) return
  if (!device.lastSeenAt && now - device.createdAt.getTime() < SETUP_MS) return
  const idle = now - (await lastUse(device, now, deps))

  if (idle < limit - ASK_BEFORE_MS || (await deps.busy(device))) return
  const used = await deps.inUse(device)

  if (used) await deps.note(device, { servedAt: new Date(now) })
  if (used !== false || idle < limit) return
  if ((await deps.pause(device)) === false) return
  await deps.note(device, { servedAt: undefined, unseen: undefined })
  logEvent('info', 'agent.box.idle_paused', {
    team_id: device.box.teamId,
    device_id: device.deviceId,
    idle_minutes: Math.round(idle / 60_000),
  })
}

/** Looks at the computers of one account, each against its own limit. */
export async function checkAccount(
  devices: IdleDevice[],
  now: number,
  deps: IdleSweepDeps,
  limitOf = (device: IdleDevice) => idleLimit(device.box, now),
) {
  const [first] = devices

  if (!first) return
  const running = await deps.running(first.box)

  for (const device of devices) {
    if (!running.has(device.box.sandboxId)) continue
    try {
      await check(device, now, deps, limitOf(device))
    } catch (error) {
      // Not known to be unused, so it stays on; the next sweep looks again.
      logError('agent.box.idle_check_failed', error, {
        team_id: device.box.teamId,
        device_id: device.deviceId,
      })
    }
  }
}

export async function sweepIdleBoxes(now = Date.now(), deps = idleSweepDeps): Promise<void> {
  if (!(await claimRun('agent:idle-box-sweep', SWEEP_MS - 5_000))) return
  const due = (await deps.devices()).filter(({ box }) => idleLimit(box, now) !== null)
  const accounts = [...Map.groupBy(due, ({ box }) => `${box.teamId}\n${box.accountId}`).values()]

  for (let i = 0; i < accounts.length; i += ACCOUNTS_AT_ONCE)
    await Promise.all(
      accounts.slice(i, i + ACCOUNTS_AT_ONCE).map((devices) =>
        checkAccount(devices, now, deps).catch((error: unknown) => {
          logError('agent.box.idle_account_failed', error, { team_id: devices[0]?.box.teamId })
        }),
      ),
    )
}

export function startIdleBoxSweep(): () => void {
  if (!boxesReachable()) return () => {}
  let running = false
  const sweep = async () => {
    if (running) return
    running = true
    try {
      await sweepIdleBoxes()
    } catch (error) {
      logError('agent.box.idle_sweep_failed', error)
    } finally {
      running = false
    }
  }
  const timer = setInterval(() => void sweep(), SWEEP_MS)

  timer.unref()

  return () => {
    clearInterval(timer)
  }
}
