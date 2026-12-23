// The iPhone's side of a device app call (MEP-194): no tunnel, a pending call. The tool leaves the
// call, the app takes it while it is open and answers once, and the tool reads that answer. If
// nothing comes back in time the bot says so and never pretends to have a current answer. The
// database keeps only the call's references and state; its arguments and its answer stay in this
// replica's memory and travel only over pub/sub (bodies.ts), a sealed app's answer (types.ts) sealed to a
// key of that one call (seal.ts). While it waits the tool checks again that the turn, the team and the
// grant still hold, and an answer that arrives after they stop is thrown away.
import { logEvent } from '@/lib/observability'

import { busDeviceAppBodyRelay } from './bodies'
import { mongoDeviceAppInstallationStore } from './installations'
import { mongoPendingCallStore } from './pending'
import { sealFor } from './seal'
import { ENDED, ENDED_UNSENT, refusal } from './transport'
import { isSealedApp } from './types'
import { isWrite, unknownOutcome } from './writes'

import type { DeviceAppBodyRelay, HeldCall } from './bodies'
import type { DeviceAppInstallationStore } from './installations'
import type { PendingCallStore, PendingDeviceAppCall, PendingStatus } from './pending'
import type { CallSeal } from './seal'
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

export type IphoneTransportDeps = {
  installations: DeviceAppInstallationStore
  pending: PendingCallStore
  bodies: DeviceAppBodyRelay
  now: () => Date
  sleep: (ms: number) => Promise<void>
  pollMs: number
}

const defaults = (): IphoneTransportDeps => ({
  installations: mongoDeviceAppInstallationStore(),
  pending: mongoPendingCallStore(),
  bodies: busDeviceAppBodyRelay(),
  now: () => new Date(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  pollMs: 500,
})

const OPEN_HINT = 'Mexerica may need to be open on the iPhone. Nothing was read or changed.'

function timedOut(call: DeviceAppCall, stage: PendingStatus): DeviceAppResult {
  logEvent('info', 'mexerica.device_app.iphone_timeout', {
    session_id: call.session,
    app: call.app,
    operation: call.op,
    stage,
  })

  if (stage === 'pending')
    return refusal('busy', `The iPhone did not pick this up in time. ${OPEN_HINT}`)

  return unknownOutcome(
    call,
    'The iPhone took this but did not answer in time, so whether it ran is unknown. Do not repeat a change without checking first.',
  )
}

/** Why the call stopped when the turn, team or grant ended: once taken, a change may have run. */
const endedAt = (call: DeviceAppCall, stage: PendingStatus): DeviceAppResult =>
  stage === 'pending' ? ENDED_UNSENT : unknownOutcome(call, ENDED)

/** When waiting on this record ends. */
const deadline = (doc: PendingDeviceAppCall) =>
  doc.status !== 'pending' && doc.leaseUntil ? doc.leaseUntil : doc.expiresAt

/** The iPhone's answer, used only while the turn, team and grant still hold. */
async function answerOf(
  deps: IphoneTransportDeps,
  call: DeviceAppCall,
  held: HeldCall,
  still: DeviceAppStillValid,
): Promise<DeviceAppResult> {
  const result = await held.result

  await deps.pending.drop(call.id, 'answering')

  return (await still()) ? result : unknownOutcome(call, ENDED)
}

/** A sealed app's answer, opened here; one not sealed to this call's key is never used. */
function opened(seal: CallSeal | null, result: DeviceAppResult): DeviceAppResult {
  if (!seal || !result.ok) return result
  const data = seal.open(result.data)

  return data === undefined
    ? refusal('failed', 'The iPhone’s answer was not sealed for this call, so it was not used.')
    : { ok: true, data }
}

/** Whether the tool should check the turn, team and grant again before the last check runs out. */
const checkDue = (deps: IphoneTransportDeps, doc: PendingDeviceAppCall, checkedUntil: Date) =>
  doc.status !== 'answering' && deps.now().getTime() >= checkedUntil.getTime() - ALIVE_MS / 2

/** Follows the call until its answer, its deadline, or a check that no longer holds. */
async function waitForAnswer(
  deps: IphoneTransportDeps,
  call: DeviceAppCall,
  held: HeldCall,
  still: DeviceAppStillValid,
  firstCheckUntil: Date,
): Promise<DeviceAppResult> {
  let checkedUntil = firstCheckUntil

  for (;;) {
    if (held.answered()) return await answerOf(deps, call, held, still)
    const doc = await deps.pending.get(call.id)

    if (!doc) return refusal('failed', 'This call was closed before the iPhone answered it.')
    if (deps.now() >= deadline(doc)) {
      if (await deps.pending.drop(call.id, doc.status)) return timedOut(call, doc.status)
      continue
    }
    if (checkDue(deps, doc, checkedUntil)) {
      if (!(await still())) {
        if (await deps.pending.drop(call.id, doc.status)) return endedAt(call, doc.status)
        continue
      }
      checkedUntil = new Date(deps.now().getTime() + ALIVE_MS)
      await deps.pending.alive(call.id, checkedUntil)
    }
    await Promise.race([deps.sleep(deps.pollMs), held.result])
  }
}

export function iphoneTransport(overrides: Partial<IphoneTransportDeps> = {}): DeviceAppsTransport {
  const deps = { ...defaults(), ...overrides }

  return {
    call: async ({ userId, teamId, deviceId, turn }, call, still = () => Promise.resolve(true)) => {
      if (!deps.bodies.available())
        return refusal('unsupported', 'This server cannot reach an iPhone: it has no Redis.')
      const install = await deps.installations.get(userId, deviceId)

      if (!install) return refusal('failed', 'This iPhone is no longer connected.')
      if (!install.operations.includes(`${call.app}.${call.op}`))
        return refusal(
          'unsupported',
          call.app === 'health'
            ? 'Mexerica on this iPhone needs an update to read the health summary. Nothing was read.'
            : 'This iPhone does not offer this.',
        )
      if (isWrite(call.app, call.op) && !install.writeKeys)
        return refusal(
          'unsupported',
          'Mexerica on this iPhone needs an update to change this. Nothing was changed.',
        )
      const seal = isSealedApp(call.app) ? sealFor(call.id) : null

      if (call.app === 'location' && !install.sealsLocation)
        return refusal(
          'unsupported',
          'Mexerica on this iPhone needs an update to share the location. Nothing was read.',
        )
      // The body is ready to be asked for before the call can be taken.
      const held = await deps.bodies
        .hold(seal ? { ...call, seal: seal.key } : call)
        .catch(() => null)

      if (!held)
        return refusal(
          'busy',
          'The call could not be handed to the iPhone. Nothing was read or changed.',
        )
      try {
        const created = deps.now()

        await deps.pending.create({
          _id: call.id,
          userId,
          teamId,
          botId: call.session,
          installationId: deviceId,
          app: call.app,
          op: call.op,
          turn: {
            sessionId: turn.sessionId,
            turnKey: turn.turnKey,
            jti: turn.jti,
            mintedAt: turn.mintedAt,
            messageId: turn.messageId,
          },
          status: 'pending',
          createdAt: created,
          expiresAt: new Date(created.getTime() + CLAIM_WINDOW_MS),
          aliveUntil: new Date(created.getTime() + ALIVE_MS),
          purgeAt: new Date(created.getTime() + PURGE_AFTER_MS),
        })

        return opened(
          seal,
          await waitForAnswer(deps, call, held, still, new Date(created.getTime() + ALIVE_MS)),
        )
      } finally {
        held.release()
      }
    },
  }
}
