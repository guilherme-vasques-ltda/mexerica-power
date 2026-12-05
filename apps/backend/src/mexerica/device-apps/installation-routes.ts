// The iPhone's own routes for device apps (MEP-194). The app, signed in as the person, registers
// its install, waits for the next call while it is open, and answers it once. Only the person's
// app session reaches them, never a CLI token, a bot or a runtime, and only for their own installs.
// Waiting and answering also take the install's own secret, so a session alone never stands in for
// the iPhone. Before a call is handed out and again before its answer is taken, the grant, the
// person's team, the turn it was sent from and the waiting tool are checked; a call that fails any
// of them is closed. Its arguments and its answer go to and from the replica whose tool sent it.
// Past the secret's deadline waiting and answering get 401; registering again rotates it.
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import {
  credentialInTime,
  credentialMatches,
  iphoneOperations,
  renewCredential,
} from './installations'
import { LEASE_MS } from './iphone-transport'
import { decideAccess, operationKind } from './policy'
import { parseDeviceAppResult } from './transport'

import type { DeviceAppBodyRelay } from './bodies'
import type { DeviceAppGrantStore } from './grants'
import type {
  DeviceAppInstallation,
  DeviceAppInstallationStore,
  RegisteredInstallation,
} from './installations'
import type { LiveTurn } from './live-turn'
import type { PendingCallStore, PendingDeviceAppCall } from './pending'
import type { AuthVariables } from '@/middleware/auth'
import type { Hono, MiddlewareHandler } from 'hono'

export type InstallationRouteDeps = {
  installations: () => DeviceAppInstallationStore
  pending: () => PendingCallStore
  bodies: () => DeviceAppBodyRelay
  store: () => DeviceAppGrantStore
  /** Whether the person still belongs to this team. */
  member: (userId: string, teamId: string) => Promise<boolean>
  /** Whether the turn a call was sent from is still the conversation's active one, still tied. */
  turnLive: (turn: LiveTurn) => Promise<boolean>
  now: () => Date
  sleep: (ms: number) => Promise<void>
  pollMs: number
}

/** The longest a wait for the next call is held open. */
export const MAX_WAIT_SECONDS = 25
/** The largest answer an iPhone may send back. */
export const MAX_RESULT_BYTES = 1_048_576
/** The header that carries the install's secret on every wait and answer. */
export const CREDENTIAL_HEADER = 'x-mexerica-device-credential'

const registerBody = z
  .object({
    installationId: z.string().min(1).max(100).optional(),
    credential: z.string().min(1).max(200).optional(),
    label: z.string().trim().min(1).max(80),
    platform: z.literal('ios'),
    operations: z.record(z.string().max(40), z.array(z.string().max(40)).max(20)),
  })
  .strict()

const view = ({ _id, label, platform, operations, lastSeenAt }: DeviceAppInstallation) => ({
  installationId: _id,
  label,
  platform,
  operations,
  lastSeenAt: lastSeenAt.toISOString(),
})

/** The call, read again: still taken by this install, within its lease, and still allowed. */
async function stillTaken(
  deps: InstallationRouteDeps,
  { userId, id, callId }: { userId: string; id: string; callId: string },
  allowed: (doc: PendingDeviceAppCall) => Promise<boolean>,
): Promise<PendingDeviceAppCall | null> {
  const doc = await deps.pending().get(callId)

  if (
    doc?.userId !== userId ||
    doc.installationId !== id ||
    doc.status !== 'claimed' ||
    !doc.leaseUntil ||
    doc.leaseUntil <= deps.now() ||
    !(await deps.installations().get(userId, id))
  )
    return null

  return (await allowed(doc)) ? doc : null
}

/** A kept install near or past its deadline comes back with a new secret; the old one stops. */
async function renewedIfDue(deps: InstallationRouteDeps, found: RegisteredInstallation) {
  if (found.credential) return { registered: found, outcome: 'created' }
  const renewed = await renewCredential(deps.installations(), found.install, deps.now())

  if (renewed === 'lost')
    throw new AppError(403, 'device_credential_invalid', 'Register this iPhone again')

  return renewed
    ? { registered: renewed, outcome: 'renewed' }
    : { registered: found, outcome: 'kept' }
}

export function mountInstallationRoutes(
  app: Hono<{ Variables: AuthVariables }>,
  guard: MiddlewareHandler<{ Variables: AuthVariables }>,
  available: () => void,
  deps: InstallationRouteDeps,
) {
  const own = async (userId: string, id: string) => {
    const install = id.length <= 100 ? await deps.installations().get(userId, id) : null

    if (!install) throw new AppError(404, 'device_not_found', 'Device not found')

    return install
  }
  /** The person's install, and the request carries its secret, still within its deadline. */
  const proven = async (userId: string, id: string, credential: string | undefined) => {
    const install = await own(userId, id)

    if (!credentialMatches(install, credential))
      throw new AppError(403, 'device_credential_invalid', 'Register this iPhone again')
    if (!(await credentialInTime(deps.installations(), install, deps.now())))
      throw new AppError(401, 'device_credential_expired', 'Register this iPhone again')

    return install
  }
  /** The tool still waits, its turn still holds, the person is in the team and the grant allows it. */
  const stillAllowed = async (doc: PendingDeviceAppCall) => {
    if (doc.aliveUntil <= deps.now()) return false
    const kind = operationKind(doc.app, doc.op)

    if (!kind || !(await deps.member(doc.userId, doc.teamId))) return false
    if (!(await deps.turnLive({ ...doc.turn, userId: doc.userId, teamId: doc.teamId })))
      return false
    const access = await deps.store().access({
      userId: doc.userId,
      teamId: doc.teamId,
      botId: doc.botId,
      deviceId: doc.installationId,
      app: doc.app,
    })

    return decideAccess(kind, access).decision !== 'deny'
  }
  const closeCall = async (doc: PendingDeviceAppCall) => {
    await deps.pending().drop(doc._id, doc.status)
  }

  app.get('/mexerica-device-apps/installations', guard, async (c) => {
    available()
    c.header('Cache-Control', 'no-store')

    return c.json({
      installations: (await deps.installations().list(c.get('userId'))).map(view),
    })
  })

  app.post('/mexerica-device-apps/installations', guard, async (c) => {
    available()
    const body = registerBody.safeParse(await c.req.json().catch(() => null))

    if (!body.success) throw new AppError(400, 'invalid_request', 'Invalid request')
    const { installationId, credential, label, operations } = body.data
    const found = await deps
      .installations()
      .register(
        c.get('userId'),
        installationId ? { id: installationId, credential } : undefined,
        { label, operations: iphoneOperations(operations) },
        deps.now(),
      )

    if (!found) throw new AppError(409, 'device_app_installation_limit', 'Remove an iPhone first')
    const { registered, outcome } = await renewedIfDue(deps, found)
    const { install } = registered

    logEvent('info', 'mexerica.device_app.installation', {
      outcome,
      operations: install.operations.length,
    })
    c.header('Cache-Control', 'no-store')

    return c.json(
      registered.credential
        ? { ...view(install), credential: registered.credential }
        : view(install),
    )
  })

  app.delete('/mexerica-device-apps/installations/:installationId', guard, async (c) => {
    available()
    const userId = c.get('userId')
    const id = c.req.param('installationId')

    await own(userId, id)
    await deps.installations().revoke(userId, id)
    await deps.pending().dropInstallation(userId, id)
    await deps.store().forgetDevice(userId, id)
    logEvent('info', 'mexerica.device_app.installation', { outcome: 'revoked' })

    return c.json({ ok: true })
  })

  // The open app waits here for its next call and takes it once; 204 when none came in time.
  app.get('/mexerica-device-apps/installations/:installationId/next', guard, async (c) => {
    available()
    const userId = c.get('userId')
    const id = c.req.param('installationId')

    const credential = c.req.header(CREDENTIAL_HEADER)

    await proven(userId, id, credential)
    await deps.installations().touch(userId, id, deps.now())
    const asked = Number(c.req.query('wait') ?? MAX_WAIT_SECONDS)
    const wait = Number.isFinite(asked) ? Math.min(Math.max(asked, 0), MAX_WAIT_SECONDS) : 0
    const until = deps.now().getTime() + wait * 1000
    const signal = c.req.raw.signal

    c.header('Cache-Control', 'no-store')
    for (;;) {
      // Revoked while waiting: the app learns it on this answer.
      if (!(await deps.installations().get(userId, id))) return c.body(null, 404)
      const doc = await deps.pending().claim(userId, id, deps.now(), LEASE_MS)

      if (doc) {
        // The replica that sent the call keeps its body; gone, the call cannot run.
        const call = (await stillAllowed(doc)) ? await deps.bodies().fetch(doc._id) : null

        if (!call) {
          await closeCall(doc)
          continue
        }
        // Anything may have ended while the body was on its way: check it all again first.
        const fresh = await stillTaken(deps, { userId, id, callId: doc._id }, stillAllowed)

        if (fresh) return c.json({ call: { t: 'call', v: 1, ...call } })
        await closeCall(doc)

        return c.body(null, 204)
      }
      if (signal.aborted || deps.now().getTime() >= until) return c.body(null, 204)
      await deps.sleep(deps.pollMs)
    }
  })

  app.post(
    '/mexerica-device-apps/installations/:installationId/results/:callId',
    guard,
    async (c) => {
      available()
      const userId = c.get('userId')
      const id = c.req.param('installationId')
      const callId = c.req.param('callId')

      await proven(userId, id, c.req.header(CREDENTIAL_HEADER))
      const text = await c.req.text()

      if (callId.length > 100 || text.length > MAX_RESULT_BYTES)
        throw new AppError(400, 'invalid_request', 'Invalid request')
      const frame = parseFrame(text)
      const result = parseDeviceAppResult(frame, callId)
      const closed = () =>
        new AppError(409, 'device_app_call_closed', 'This call is no longer open')
      const doc = await deps.pending().get(callId)

      if (
        doc?.userId !== userId ||
        doc.installationId !== id ||
        doc.status !== 'claimed' ||
        !doc.leaseUntil ||
        doc.leaseUntil <= deps.now()
      )
        throw closed()
      // Only the one request that reserves the answer may hand it back or close the call.
      if (!(await deps.pending().reserve(userId, id, callId, deps.now()))) throw closed()
      const reserved = { ...doc, status: 'answering' as const }

      if (!(await stillAllowed(reserved)) || !(await deps.bodies().deliver(callId, result))) {
        await closeCall(reserved)
        throw closed()
      }

      return c.json({ ok: true })
    },
  )
}

function parseFrame(text: string): unknown {
  try {
    return JSON.parse(text) as unknown
  } catch {
    throw new AppError(400, 'invalid_request', 'Invalid request')
  }
}
