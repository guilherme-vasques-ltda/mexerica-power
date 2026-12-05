// The iPhone's own routes for device apps (MEP-194). The app, signed in as the person, registers
// its install, waits for the next call while it is open, and answers it once. Only the person's
// app session reaches them, never a CLI token, a bot or a runtime, and only for their own installs.
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import { iphoneOperations } from './installations'
import { LEASE_MS } from './iphone-transport'
import { parseDeviceAppResult } from './transport'

import type { DeviceAppGrantStore } from './grants'
import type { DeviceAppInstallation, DeviceAppInstallationStore } from './installations'
import type { PendingCallStore } from './pending'
import type { AuthVariables } from '@/middleware/auth'
import type { Hono, MiddlewareHandler } from 'hono'

export type InstallationRouteDeps = {
  installations: () => DeviceAppInstallationStore
  pending: () => PendingCallStore
  store: () => DeviceAppGrantStore
  now: () => Date
  sleep: (ms: number) => Promise<void>
  pollMs: number
}

/** The longest a wait for the next call is held open. */
export const MAX_WAIT_SECONDS = 25
/** The largest answer an iPhone may send back. */
export const MAX_RESULT_BYTES = 1_048_576

const registerBody = z
  .object({
    installationId: z.string().min(1).max(100).optional(),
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
    const { installationId, label, operations } = body.data
    const install = await deps
      .installations()
      .register(
        c.get('userId'),
        installationId,
        { label, operations: iphoneOperations(operations) },
        deps.now(),
      )

    if (!install) throw new AppError(409, 'device_app_installation_limit', 'Remove an iPhone first')
    logEvent('info', 'mexerica.device_app.installation', {
      outcome: install._id === installationId ? 'kept' : 'created',
      operations: install.operations.length,
    })

    return c.json(view(install))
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

    await own(userId, id)
    await deps.installations().touch(userId, id, deps.now())
    const asked = Number(c.req.query('wait') ?? MAX_WAIT_SECONDS)
    const wait = Number.isFinite(asked) ? Math.min(Math.max(asked, 0), MAX_WAIT_SECONDS) : 0
    const until = deps.now().getTime() + wait * 1000
    const signal = c.req.raw.signal

    c.header('Cache-Control', 'no-store')
    for (;;) {
      // Revoked while waiting: the app learns it on this answer.
      if (!(await deps.installations().get(userId, id))) return c.body(null, 404)
      const call = await deps.pending().claim(userId, id, deps.now(), LEASE_MS)

      if (call) return c.json({ call: { t: 'call', v: 1, ...call } })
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

      await own(userId, id)
      const text = await c.req.text()

      if (callId.length > 100 || text.length > MAX_RESULT_BYTES)
        throw new AppError(400, 'invalid_request', 'Invalid request')
      const frame = parseFrame(text)
      const result = parseDeviceAppResult(frame, callId)
      const taken = await deps.pending().answer(userId, id, callId, result, deps.now())

      if (!taken) throw new AppError(409, 'device_app_call_closed', 'This call is no longer open')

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
