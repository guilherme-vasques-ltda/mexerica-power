// The iPhone's side of a device app call (MEP-194): no tunnel, a pending call. The tool leaves the
// call, the app takes it while it is open and answers once, and the tool reads that answer. If
// nothing comes back in time the bot says so and never pretends to have a current answer. The
// database keeps only the call's references and state; its arguments and its answer go through
// Redis with a short TTL (bodies.ts). While it waits the tool checks again that the turn, the
// team and the grant still hold, and an answer that arrives after they stop is thrown away.
import { logEvent } from '@/lib/observability'

import { redisDeviceAppBodyStore } from './bodies'
import { mongoDeviceAppInstallationStore } from './installations'
import { mongoPendingCallStore } from './pending'

import type { DeviceAppBodyStore } from './bodies'
import type { DeviceAppInstallationStore } from './installations'
import type { PendingCallStore, PendingDeviceAppCall, PendingStatus } from './pending'
import type {
  DeviceAppCall,
  DeviceAppResult,
  DeviceAppStillValid,
  DeviceAppsTransport,
} from './transport'

/** How long a call waits for the iPhone to take it. */
export const CLAIM_WINDOW_MS = 45_000
/** How long the iPhone that took a call has to answer it. */
export const LEASE_MS = 30_000
/** Whatever is left is removed by the TTL index after this. */
export const PURGE_AFTER_MS = 5 * 60_000
/** How long one check of the turn, team and grant lets the call be taken or answered. */
export const ALIVE_MS = 5_000
/** How long an answer waits in Redis for the tool to read it. */
export const RESULT_TTL_MS = 60_000

export type IphoneTransportDeps = {
  installations: DeviceAppInstallationStore
  pending: PendingCallStore
  bodies: DeviceAppBodyStore
  now: () => Date
  sleep: (ms: number) => Promise<void>
  pollMs: number
}

const defaults = (): IphoneTransportDeps => ({
  installations: mongoDeviceAppInstallationStore(),
  pending: mongoPendingCallStore(),
  bodies: redisDeviceAppBodyStore(),
  now: () => new Date(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  pollMs: 500,
})

const refusal = (code: 'busy' | 'failed' | 'unsupported', message: string): DeviceAppResult => ({
  ok: false,
  error: { code, message },
})

const OPEN_HINT = 'Mexerica may need to be open on the iPhone. Nothing was read or changed.'
const ENDED =
  'This turn, the person’s team or the permission ended meanwhile, so the iPhone’s answer was not used.'

const LOST = refusal('failed', 'The iPhone’s answer was lost, so whether it ran is unknown.')

function timedOut(call: DeviceAppCall, stage: PendingStatus): DeviceAppResult {
  logEvent('info', 'mexerica.device_app.iphone_timeout', {
    session_id: call.session,
    app: call.app,
    operation: call.op,
    stage,
  })

  return stage === 'pending'
    ? refusal('busy', `The iPhone did not pick this up in time. ${OPEN_HINT}`)
    : refusal(
        'failed',
        'The iPhone took this but did not answer in time, so whether it ran is unknown. Do not repeat a change without checking first.',
      )
}

/** When waiting on this record ends. */
const deadline = (doc: PendingDeviceAppCall) =>
  doc.status === 'claimed' && doc.leaseUntil ? doc.leaseUntil : doc.expiresAt

/** The iPhone's answer, read once, and used only while the turn, team and grant still hold. */
async function answerOf(
  deps: IphoneTransportDeps,
  doc: PendingDeviceAppCall,
  still: DeviceAppStillValid,
): Promise<DeviceAppResult> {
  const result = await deps.bodies.takeResult(doc._id)

  if (await deps.pending.drop(doc._id, 'answered')) await deps.bodies.drop(doc._id)

  return (await still()) ? (result ?? LOST) : refusal('failed', ENDED)
}

/** Follows the call until its answer, its deadline, or a check that no longer holds. */
async function waitForAnswer(
  deps: IphoneTransportDeps,
  call: DeviceAppCall,
  still: DeviceAppStillValid,
  firstCheckUntil: Date,
): Promise<DeviceAppResult> {
  let checkedUntil = firstCheckUntil
  const close = async (doc: PendingDeviceAppCall) => {
    const dropped = await deps.pending.drop(call.id, doc.status)

    if (dropped) await deps.bodies.drop(call.id)

    return dropped
  }

  for (;;) {
    const doc = await deps.pending.get(call.id)

    if (!doc) {
      await deps.bodies.drop(call.id)

      return refusal('failed', 'This call was closed before the iPhone answered it.')
    }
    if (doc.status === 'answered') return await answerOf(deps, doc, still)
    if (deps.now() >= deadline(doc)) {
      if (await close(doc)) return timedOut(call, doc.status)
      continue
    }
    if (deps.now().getTime() >= checkedUntil.getTime() - ALIVE_MS / 2) {
      if (!(await still())) {
        if (await close(doc)) return refusal('failed', ENDED)
        continue
      }
      checkedUntil = new Date(deps.now().getTime() + ALIVE_MS)
      await deps.pending.alive(call.id, checkedUntil)
    }
    await deps.sleep(deps.pollMs)
  }
}

export function iphoneTransport(overrides: Partial<IphoneTransportDeps> = {}): DeviceAppsTransport {
  const deps = { ...defaults(), ...overrides }

  return {
    call: async ({ userId, teamId, deviceId }, call, still = () => Promise.resolve(true)) => {
      if (!deps.bodies.available())
        return refusal('unsupported', 'This server cannot reach an iPhone: it has no Redis.')
      const install = await deps.installations.get(userId, deviceId)

      if (!install) return refusal('failed', 'This iPhone is no longer connected.')
      if (!install.operations.includes(`${call.app}.${call.op}`))
        return refusal('unsupported', 'This iPhone does not offer this.')
      const created = deps.now()

      await deps.pending.create({
        _id: call.id,
        userId,
        teamId,
        botId: call.session,
        installationId: deviceId,
        app: call.app,
        op: call.op,
        status: 'pending',
        createdAt: created,
        expiresAt: new Date(created.getTime() + CLAIM_WINDOW_MS),
        aliveUntil: new Date(created.getTime() + ALIVE_MS),
        purgeAt: new Date(created.getTime() + PURGE_AFTER_MS),
      })
      if (!(await deps.bodies.putCall(call, CLAIM_WINDOW_MS))) {
        await deps.pending.drop(call.id, 'pending')

        return refusal(
          'busy',
          'The call could not be handed to the iPhone. Nothing was read or changed.',
        )
      }

      return await waitForAnswer(deps, call, still, new Date(created.getTime() + ALIVE_MS))
    },
  }
}
