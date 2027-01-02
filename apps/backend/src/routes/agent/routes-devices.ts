// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Hono } from 'hono'
import { z } from 'zod'

import { forgetOwnSignIn } from '@/lib/agent/devices/agent-sign-ins'
import {
  conversationTitlesFor,
  decodeAuditCursor,
  listDeviceExecAudit,
} from '@/lib/agent/devices/audit'
import { deviceAccessDeps, requireDeviceAccess } from '@/lib/agent/devices/box-access'
import { deleteBox } from '@/lib/agent/devices/box-delete'
import {
  boxBackendUrl,
  boxPausedBy,
  boxState,
  boxesAvailable,
  boxesReachable,
  createBox,
  pauseBox,
  resumeBox,
} from '@/lib/agent/devices/box-instabox'
import { readBoxMetrics } from '@/lib/agent/devices/box-metrics'
import { setTeamUse } from '@/lib/agent/devices/device-grants'
import {
  DEVICE_JOIN_TOKEN_DEFAULT_TTL_SEC,
  DEVICE_JOIN_TOKEN_MAX_TTL_SEC,
  issueDeviceJoinToken,
} from '@/lib/agent/devices/join-tokens'
import { tunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { holderChannel } from '@/lib/agent/devices/local-runtime/protocol'
import { forgetDeviceShares } from '@/lib/agent/devices/local-share-revoke'
import { isDevicePresent } from '@/lib/agent/devices/presence'
import { stopDeviceTurns } from '@/lib/agent/devices/revoked-turns'
import {
  deleteAgentDevice,
  getAgentDevice,
  listAgentDevicesForUser,
  renameAgentDevice,
  revokeAgentDeviceCredential,
  upsertAgentDevice,
} from '@/lib/agent/devices/store'
import { boxDesktops, ownComputer } from '@/lib/claude-code-preview/session-desktops'
import { AppError } from '@/lib/errors'
import { getTeamMembers } from '@/lib/identity'
import { logError } from '@/lib/observability'
import { zv } from '@/lib/validate'
import { endCloudWork } from '@/mexerica/cloud-work/computer'
import { isBase } from '@/mexerica/cloud-work/base-work'
import { cloudWorkDeps } from '@/mexerica/cloud-work/deps'
import { fromSignedInApp } from '@/mexerica/owner-typed'
import { pendingRevocations } from '@/mexerica/computer-access/revoking'
import { revokeShare } from '@/mexerica/computer-access/share-revocation'
import { configuredCliInstallerUrl, joinTokenResponse } from '@/mexerica/join-token-response'

import { agent } from './router'
import { createDeviceAgentRoutes } from './routes-device-agents'
import { createDeviceSignInRoutes } from './routes-device-sign-in'
import { createAgentDeviceBoxRoutes } from './routes-devices-box'
import { readTeamIdCandidate } from './team-scope'

import type { CloudWorkOwner } from '@/mexerica/cloud-work/computer'
import type { DeviceAccessDeps } from '@/lib/agent/devices/box-access'
import type { BoxProvider } from '@/lib/agent/devices/box-instabox'
import type { HolderMessage } from '@/lib/agent/devices/local-runtime/protocol'
import type { AgentDevice, AgentDeviceRegistration } from '@/lib/agent/devices/store'
import type { AuthVariables } from '@/middleware/auth'

const deviceRegistrationSchema = z.object({
  deviceId: z.string().trim().min(1).max(128),
  label: z.string().trim().min(1).max(200),
  platform: z.string().trim().min(1).max(64),
  model: z.string().trim().min(1).max(64).optional(),
  allowLocalExec: z.boolean(),
})

const joinTokenSchema = z.object({
  label: z.string().trim().min(1).max(200).optional(),
  expiresInSec: z
    .number()
    .int()
    .min(60)
    .max(DEVICE_JOIN_TOKEN_MAX_TTL_SEC)
    .default(DEVICE_JOIN_TOKEN_DEFAULT_TTL_SEC),
})

const auditQuerySchema = z.object({
  includeUnfinished: z.enum(['true', 'false']).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  before: z
    .string()
    .max(100)
    .refine((value) => decodeAuditCursor(value) !== null, 'Invalid cursor')
    .optional(),
})

export type AgentDeviceRouteDependencies = {
  access: DeviceAccessDeps
  setTeamUse: typeof setTeamUse
  teamMembers: (teamId: string) => Promise<{ id: string; role: string }[]>
  waitingRevocations: typeof pendingRevocations
  revokeStreams: typeof revokeShare
  readMetrics: typeof readBoxMetrics
  upsertAgentDevice: (userId: string, device: AgentDeviceRegistration) => Promise<void>
  getAgentDevice: (userId: string, deviceId: string) => Promise<AgentDevice | null>
  listDeviceExecAudit: typeof listDeviceExecAudit
  conversationTitlesFor: (sessionIds: string[]) => Promise<Map<string, string>>
  boxDesktops: typeof boxDesktops
  ownComputer: typeof ownComputer
  issueJoinToken: typeof issueDeviceJoinToken
  revokeCredential: (userId: string, deviceId: string) => Promise<boolean>
  disconnect: (userId: string, deviceId: string) => Promise<void>
  listDevices: (userId: string) => Promise<AgentDevice[]>
  isOnline: (userId: string, deviceId: string) => Promise<boolean>
  /** Mexerica (MEP-1145): undefined when the computer's app does not say. */
  computerPaused?: (userId: string, deviceId: string) => Promise<boolean | undefined>
  deleteDevice: (userId: string, deviceId: string) => Promise<boolean>
  /** Mexerica: ends the machine of a cloud computer, with its disk. */
  endCloudWork: (owner: CloudWorkOwner) => Promise<void>
  /** Forgets every team's answers and trusts about a computer that is going away. */
  forgetDeviceShares: typeof forgetDeviceShares
  forgetOwnSignIn: typeof forgetOwnSignIn
  renameDevice: (userId: string, deviceId: string, label: string) => Promise<boolean>
  /** Where a joining machine dials: this deployment's public URL, if it has one. */
  publicUrl: () => string | undefined
  cliInstallUrl?: () => string | undefined
  /** Null only in tests that have no Box provider. */
  box: BoxProvider | null
}

const defaultDependencies: AgentDeviceRouteDependencies = {
  access: deviceAccessDeps,
  setTeamUse,
  teamMembers: (teamId) => getTeamMembers(teamId),
  waitingRevocations: pendingRevocations,
  revokeStreams: revokeShare,
  readMetrics: (userId, deviceId, demand) => readBoxMetrics(userId, deviceId, demand),
  upsertAgentDevice,
  getAgentDevice,
  issueJoinToken: issueDeviceJoinToken,
  revokeCredential: revokeAgentDeviceCredential,
  disconnect: async (userId, deviceId) => {
    await tunnelBus().publish(
      holderChannel(userId, deviceId),
      JSON.stringify({ t: 'revoke' } satisfies HolderMessage),
    )
  },
  listDeviceExecAudit,
  conversationTitlesFor,
  boxDesktops,
  ownComputer,
  listDevices: listAgentDevicesForUser,
  isOnline: isDevicePresent,
  computerPaused: async (userId, deviceId) =>
    (await runtimePresenceStore().get(userId, deviceId))?.status?.computerPaused,
  // Its turns first: once removed, the computer lets no one in to stop them.
  deleteDevice: async (userId, deviceId) => {
    await stopDeviceTurns(userId, deviceId)

    return deleteAgentDevice(userId, deviceId)
  },
  endCloudWork: (owner) => endCloudWork(owner, cloudWorkDeps()),
  forgetDeviceShares,
  forgetOwnSignIn,
  renameDevice: renameAgentDevice,
  publicUrl: boxBackendUrl,
  cliInstallUrl: configuredCliInstallerUrl,
  // Kept for managing existing Boxes even when this deployment disallows new starts.
  box: {
    create: createBox,
    pause: pauseBox,
    resume: resumeBox,
    delete: deleteBox,
    available: boxesAvailable,
    reachable: boxesReachable,
    state: boxState,
    pausedBy: boxPausedBy,
  },
}

export function createAgentDeviceRoutes(deps: AgentDeviceRouteDependencies = defaultDependencies) {
  const routes = new Hono<{ Variables: AuthVariables }>()

  routes.route('/', createAgentDeviceBoxRoutes(deps))
  routes.route('/', createDeviceAgentRoutes())
  routes.route('/', createDeviceSignInRoutes(deps))

  // A computer registers itself; a Box's row is written only by the Box routes.
  routes.put('/devices', zv('json', deviceRegistrationSchema), async (c) => {
    const registration = c.req.valid('json')

    if ((await deps.getAgentDevice(c.get('userId'), registration.deviceId))?.box)
      throw new AppError(409, 'device_is_box', 'A computer from Nuphos is not registered this way')
    await deps.upsertAgentDevice(c.get('userId'), registration)

    return c.json({ ok: true })
  })

  // One-time token for `nuphos agent --join`: the machine that uses it becomes
  // this user's device, as if they had signed in there.
  routes.post('/devices/join-tokens', zv('json', joinTokenSchema), async (c) => {
    const { label, expiresInSec } = c.req.valid('json')
    const join = await deps.issueJoinToken(c.get('userId'), {
      ...(label ? { label } : {}),
      expiresInSec,
      signedInAt: c.get('signedInAt'),
    })

    return c.json(joinTokenResponse(join, deps.publicUrl(), deps.cliInstallUrl?.()), 201)
  })

  // Revokes the credential a join token gave this device and drops its tunnel.
  routes.delete(
    '/devices/:deviceId/credential',
    zv('param', z.object({ deviceId: z.string().trim().min(1).max(128) })),
    async (c) => {
      const { deviceId } = c.req.valid('param')
      const { userId } = await requireDeviceAccess(
        c.get('userId'),
        readTeamIdCandidate(c),
        deviceId,
        'owner',
        deps.access,
      )

      if ((await deps.getAgentDevice(userId, deviceId))?.box?.provider === 'stock')
        throw new AppError(409, 'box_state', 'This computer is not managed here')
      if (!(await deps.revokeCredential(userId, deviceId)))
        throw new AppError(404, 'credential_not_found', 'This device has no credential to revoke')
      await deps.disconnect(userId, deviceId)

      return c.json({ ok: true })
    },
  )

  // Forgets a computer, online or not, credential and agents with it; opening Nuphos there again
  // registers it again, with who signed its agents in kept (store). A Box has its own delete.
  routes.delete(
    '/devices/:deviceId',
    zv('param', z.object({ deviceId: z.string().trim().min(1).max(128) })),
    async (c) => {
      const userId = c.get('userId')
      const { deviceId } = c.req.valid('param')
      const device = await deps.getAgentDevice(userId, deviceId)

      if (!device) throw new AppError(404, 'device_not_found', 'Device is not registered')
      if (device.driverMachine)
        throw new AppError(
          400,
          'device_is_box',
          'Use update_box with delete and the provider to end this computer.',
        )
      if (device.box)
        throw new AppError(400, 'device_is_box', 'Use Delete for a computer from Nuphos')
      // Its machine goes too, or its disk would stay with nobody able to reach it.
      if (device.cloudWork) {
        const { workId, teamId } = device.cloudWork

        // Its files are only there, so its person says so, in an app.
        if (isBase(device.cloudWork) && !fromSignedInApp(c))
          throw new AppError(
            403,
            'forbidden',
            'Only its person removes a base computer, in the app',
          )
        await deps.endCloudWork({ workId, teamId, userId })
      }
      // Forgotten before the delete, so a failure here leaves the computer registered and
      // deletable again, rather than leaving these rows behind with nothing left to match.
      await deps.forgetDeviceShares(userId, deviceId)
      await deps.deleteDevice(userId, deviceId)
      // An online computer is told it was removed and stops, rather than registering again. The
      // record is gone either way, so a failure here is logged, never the removal's.
      await Promise.all([
        deps.revokeCredential(userId, deviceId),
        deps.disconnect(userId, deviceId),
      ]).catch((error) =>
        logError('agent.device.disconnect_failed', error, { user_id: userId, device_id: deviceId }),
      )

      return c.json({ ok: true })
    },
  )

  routes.get(
    '/devices/:deviceId/audit',
    zv('param', z.object({ deviceId: z.string().trim().min(1).max(128) })),
    zv('query', auditQuerySchema),
    async (c) => {
      const { deviceId } = c.req.valid('param')
      const { userId } = await requireDeviceAccess(
        c.get('userId'),
        readTeamIdCandidate(c),
        deviceId,
        'manage',
        deps.access,
      )
      const { limit, before, includeUnfinished } = c.req.valid('query')
      const device = await deps.getAgentDevice(userId, deviceId)

      if (!device) throw new AppError(404, 'device_not_found', 'Device is not registered')
      const page = await deps.listDeviceExecAudit(userId, deviceId, {
        limit,
        ...(includeUnfinished === 'true' ? { includeUnfinished: true } : {}),
        ...(before ? { cursor: before } : {}),
      })
      const titles = await deps.conversationTitlesFor([
        ...new Set(page.entries.map((entry) => entry.sessionId)),
      ])

      return c.json({
        entries: page.entries.map((entry) => ({
          id: entry._id?.toHexString() ?? `${entry.sessionId}:${entry.requestedAt.toISOString()}`,
          deviceId: entry.deviceId,
          actorUserId: entry.actorUserId,
          conversationOwnerUserId: entry.conversationOwnerUserId,
          origin: entry.origin,
          teamId: entry.teamId,
          sessionId: entry.sessionId,
          conversationTitle: titles.get(entry.sessionId) ?? null,
          command: entry.command,
          commandRedacted: entry.commandRedacted,
          requestedAt: entry.requestedAt.toISOString(),
          dispatchedAt: entry.dispatchedAt?.toISOString() ?? null,
          finishedAt: entry.finishedAt?.toISOString() ?? null,
          durationMs: entry.durationMs,
          outcome: entry.outcome,
          exitCode: entry.exitCode ?? null,
          reason: entry.reason ?? null,
        })),
        nextCursor: page.nextCursor,
      })
    },
  )

  return routes
}

agent.route('/', createAgentDeviceRoutes())
