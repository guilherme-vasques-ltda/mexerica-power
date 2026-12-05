// The iPhone's side of a device app call (MEP-194): no tunnel, a pending call. The tool leaves the
// call, the app takes it while it is open and answers once, and the tool reads that answer. If
// nothing comes back in time the bot says so and never pretends to have a current answer.
import { logEvent } from '@/lib/observability'

import { mongoDeviceAppInstallationStore } from './installations'
import { mongoPendingCallStore } from './pending'

import type { DeviceAppInstallationStore } from './installations'
import type { PendingCallStore, PendingDeviceAppCall } from './pending'
import type { DeviceAppResult, DeviceAppsTransport } from './transport'

/** How long a call waits for the iPhone to take it. */
export const CLAIM_WINDOW_MS = 45_000
/** How long the iPhone that took a call has to answer it. */
export const LEASE_MS = 30_000
/** Whatever is left is removed by the TTL index after this. */
export const PURGE_AFTER_MS = 5 * 60_000

export type IphoneTransportDeps = {
  installations: DeviceAppInstallationStore
  pending: PendingCallStore
  now: () => Date
  sleep: (ms: number) => Promise<void>
  pollMs: number
}

const defaults = (): IphoneTransportDeps => ({
  installations: mongoDeviceAppInstallationStore(),
  pending: mongoPendingCallStore(),
  now: () => new Date(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  pollMs: 500,
})

const refusal = (code: 'busy' | 'failed' | 'unsupported', message: string): DeviceAppResult => ({
  ok: false,
  error: { code, message },
})

const OPEN_HINT = 'Mexerica may need to be open on the iPhone. Nothing was read or changed.'

/** When waiting on this record ends. */
const deadline = (doc: PendingDeviceAppCall) =>
  doc.status === 'claimed' && doc.leaseUntil ? doc.leaseUntil : doc.expiresAt

export function iphoneTransport(overrides: Partial<IphoneTransportDeps> = {}): DeviceAppsTransport {
  const deps = { ...defaults(), ...overrides }

  return {
    call: async ({ userId, deviceId }, call) => {
      const install = await deps.installations.get(userId, deviceId)

      if (!install) return refusal('failed', 'This iPhone is no longer connected.')
      if (!install.operations.includes(`${call.app}.${call.op}`))
        return refusal('unsupported', 'This iPhone does not offer this.')
      const created = deps.now()

      await deps.pending.create({
        _id: call.id,
        userId,
        installationId: deviceId,
        status: 'pending',
        call,
        createdAt: created,
        expiresAt: new Date(created.getTime() + CLAIM_WINDOW_MS),
        purgeAt: new Date(created.getTime() + PURGE_AFTER_MS),
      })
      for (;;) {
        const doc = await deps.pending.get(call.id)

        if (!doc) return refusal('failed', 'This iPhone was removed meanwhile.')
        if (doc.status === 'answered' && doc.result) {
          await deps.pending.drop(call.id, 'answered')

          return doc.result
        }
        if (deps.now() >= deadline(doc)) {
          if (!(await deps.pending.drop(call.id, doc.status))) continue
          logEvent('info', 'mexerica.device_app.iphone_timeout', {
            session_id: call.session,
            app: call.app,
            operation: call.op,
            stage: doc.status,
          })

          return doc.status === 'pending'
            ? refusal('busy', `The iPhone did not pick this up in time. ${OPEN_HINT}`)
            : refusal(
                'failed',
                'The iPhone took this but did not answer in time, so whether it ran is unknown. Do not repeat a change without checking first.',
              )
        }
        await deps.sleep(deps.pollMs)
      }
    },
  }
}
