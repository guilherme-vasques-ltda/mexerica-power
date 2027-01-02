// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Hono } from 'hono'

import { DEVICE_CREDENTIAL_PREFIX, hashDeviceSecret } from '@/lib/agent/devices/join-tokens'
import { findAgentDeviceByCredentialHash } from '@/lib/agent/devices/store'
import { AppError } from '@/lib/errors'
import { authenticateToken, getNuphosUserForCredential } from '@/lib/identity'
import { authenticateCliToken, isCliToken } from '@/lib/identity/cli-tokens'
import { bergaRouteGuard, isAgentCaller } from '@/mexerica/berga/guard'
import { reservedRouteGuard } from './reserved-guard'
import { stockDenial } from '@/mexerica/cloud-binding/gate'
import { isBotTopicSession } from '@/mexerica/bot-topics/root'
import { requireAuth } from '@/middleware/auth'

import { requireConversationRouteAccess } from './conversation-route-access'

import type { AgentDevice } from '@/lib/agent/devices/store'
import type { NuphosUser } from '@/lib/identity'
import type { AuthVariables } from '@/middleware/auth'
import type { MiddlewareHandler } from 'hono'

export type DeviceCredentialAuthDeps = {
  findDevice: (credentialHash: string) => Promise<AgentDevice | null>
  getUser: (userId: string, issuedAt: Date) => Promise<NuphosUser | null>
  denial?: typeof stockDenial
}

const liveDeviceDeps: DeviceCredentialAuthDeps = {
  findDevice: findAgentDeviceByCredentialHash,
  getUser: getNuphosUserForCredential,
}

/**
 * The device a device credential from `nuphos agent --join` names, with its owner,
 * until it is revoked; null for any other credential. A person's computer also stops
 * when they sign out everywhere. A Box belongs to its team, so no person's sessions
 * take it offline, and it has no owner here.
 */
export async function liveDevice(
  header: string | undefined,
  deps = liveDeviceDeps,
): Promise<{ device: AgentDevice; user: NuphosUser | null } | null> {
  if (!header?.startsWith(`Bearer ${DEVICE_CREDENTIAL_PREFIX}`)) return null
  const device = await deps.findDevice(hashDeviceSecret(header.slice('Bearer '.length)))
  const user =
    device && !device.box && device.credentialIssuedAt
      ? await deps.getUser(device.userId, device.credentialIssuedAt)
      : null

  if (!device || (!device.box && !user))
    throw new AppError(401, 'unauthorized', 'Invalid device credential')
  const denial = await (deps.denial ?? stockDenial)(device)

  if (denial === 'ended') throw new AppError(401, 'unauthorized', 'Invalid device credential')
  // Not 401 or 403: the computer keeps its credential and dials again later.
  if (denial) throw new AppError(423, 'computer_suspended', 'The use of this computer is suspended')

  return { device, user }
}

/**
 * Whether `header` still signs in as it did when it opened a runtime tunnel: a
 * device credential, a sign-in session or a CLI token, none revoked or expired.
 * Checking is not use: it leaves a session's idle window and a token's expiry alone.
 */
export async function stillSignedIn(
  header: string | undefined,
  deps = liveDeviceDeps,
): Promise<boolean> {
  const live = await liveDevice(header, deps).catch((error: unknown) => {
    // A suspension ends no sign-in; closing what is open is the suspension's own step.
    if (error instanceof AppError) return error.status === 423
    throw error
  })

  if (live !== null) return Boolean(live)
  const token = header?.startsWith('Bearer ') ? header.slice('Bearer '.length) : ''

  return Boolean(
    token &&
    (isCliToken(token)
      ? await authenticateCliToken(token, false)
      : await authenticateToken(token, false)),
  )
}

/**
 * A device credential opens that device's own runtime tunnel here; its only other
 * use is its owner's vault (`/vault/computer/...`): offering its key once and reading
 * an item. Every other credential goes through the ordinary session check.
 */
export function requireAuthOrDeviceCredential(
  deps = liveDeviceDeps,
): MiddlewareHandler<{ Variables: AuthVariables }> {
  return async (c, next) => {
    const live = await liveDevice(c.req.header('Authorization'), deps)

    if (!live) return requireAuth(c, next)
    const { device, user } = live

    if (c.req.path !== `/agent/devices/${encodeURIComponent(device.deviceId)}/runtime-tunnel`)
      throw new AppError(401, 'unauthorized', 'Invalid device credential')
    // A Box's userId only keys its row; the tunnel names no person.
    if (!user) {
      c.set('userId', device.userId)

      return next()
    }
    c.set('userId', user.id)
    c.set('userEmail', user.email)
    c.set('userName', user.name)
    c.set('user', user)
    await next()
  }
}

export const agent = new Hono<{ Variables: AuthVariables }>()

agent.use('*', requireAuthOrDeviceCredential())
agent.use('*', bergaRouteGuard())
agent.use('/conversations/:sessionId/*', async (c, next) => {
  const sessionId = c.req.param('sessionId')

  if (sessionId && isAgentCaller(c) && (await isBotTopicSession(sessionId)))
    throw new AppError(404, 'not_found', 'Conversation not found')
  await next()
})
// Mexerica (MEP-1574): an agent's token reaches nothing inside a reserved Bot's boundary.
agent.use('/conversations/:sessionId/*', reservedRouteGuard)
agent.use('/conversations/:sessionId', reservedRouteGuard)
agent.use('/conversations/:sessionId/*', requireConversationRouteAccess)
