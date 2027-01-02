// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the file was at the limit; the fix holder permission dep adds its lines */
import { Hono } from 'hono'
import { upgradeWebSocket } from 'hono/bun'
import { z } from 'zod'

import { config } from '@/config'
import { conversationTitlesFor } from '@/lib/agent/devices/audit'
import { canOpenDevice } from '@/lib/agent/devices/box-access'
import {
  decodeActivityCursor,
  listLocalRuntimeActivity,
} from '@/lib/agent/devices/local-runtime/activity'
import { tunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { noteBoxEviction } from '@/lib/agent/devices/box-instabox-state'
import { noteBoxPresence } from '@/lib/agent/devices/box-usage-history'
import { boxConnected } from '@/mexerica/sleep-review/store'
import { attachRuntimeTunnel } from '@/lib/agent/devices/local-runtime/holder'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { DEVICE_CREDENTIAL_PREFIX } from '@/lib/agent/devices/join-tokens'
import { recordDeviceAgents } from '@/lib/agent/devices/agent-registry-store'
import { settlePendingRemovals } from '@/lib/agent/devices/pending-removals'
import { settlePendingResets } from '@/lib/agent/devices/pending-resets'
import { adoptAnnouncedAccess } from '@/mexerica/computer-access/adopt'
import { presenceChanged } from '@/lib/agent/devices/presence-alerts'
import { wakeMissedPosts } from '@/lib/agent/channel-missed-posts'
import { deliverWaitingAnswersOn, onDevice } from '@/lib/agent/deliver-waiting-answers'
import { stopRevokedTurns } from '@/lib/agent/devices/revoked-turns'
import { getAgentDevice, isActiveTeamMember } from '@/lib/agent/devices/store'
import { recordDeviceMetricSample } from '@/lib/claude-code-preview/runtime-metrics-store'
import { AppError } from '@/lib/errors'
import { requestOrigin } from '@/lib/request-origin'
import { getTeamMembers } from '@/lib/identity'
import { logError } from '@/lib/observability'
import { permitsManagedBrowserStream } from '@/mexerica/managed-browser/policy'
import { wakeComputerWaits } from '@/mexerica/computer-wait/delivery'
import { returnFromPi } from '@/mexerica/engine/pi-return'
import { piOnFor } from '@/mexerica/engine/pi-switch'
import { outsideRequestReads } from '@/mexerica/request-reads/reads'
import { SESSION_TUNNEL_CLOSE_REVOKED, guardSessionTunnel } from '@/mexerica/session-tunnels'
import { zv } from '@/lib/validate'

import { agent, stillSignedIn } from './router'

import type { LocalRuntimeActivityPage } from '@/lib/agent/devices/local-runtime/activity'
import type { RuntimeTunnel, TunnelHolderDeps } from '@/lib/agent/devices/local-runtime/holder'
import type { LocalRuntimeStatus } from '@/lib/agent/devices/local-runtime/protocol'
import type { AgentDevice } from '@/lib/agent/devices/store'
import type { NuphosTeamMember } from '@/lib/identity'
import type { RequestOrigin } from '@/lib/request-origin'
import type { SessionTunnelEnd, SessionTunnelGuard } from '@/mexerica/session-tunnels'
import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'
import type { WSContext } from 'hono/ws'

export type DeviceRuntimeRouteDependencies = {
  getAgentDevice: (userId: string, deviceId: string) => Promise<AgentDevice | null>
  holder: TunnelHolderDeps
  listActivity: (
    ownerUserId: string,
    deviceId: string,
    options: { limit: number; cursor?: string },
  ) => Promise<LocalRuntimeActivityPage>
  conversationTitlesFor: (sessionIds: string[]) => Promise<Map<string, string>>
  getTeamMembers: (teamId: string) => Promise<NuphosTeamMember[]>
  /** Whether the Authorization a tunnel opened with still signs in; checked while it is open. */
  signedIn?: (authorization: string | undefined) => Promise<boolean>
}

const reportDeps: {
  record: typeof recordDeviceAgents
  settleRemovals: typeof settlePendingRemovals
  settleResets: typeof settlePendingResets
  adoptAccess?: typeof adoptAnnouncedAccess
  returnFromPi?: typeof returnFromPi
} = {
  record: recordDeviceAgents,
  settleRemovals: settlePendingRemovals,
  settleResets: settlePendingResets,
  adoptAccess: adoptAnnouncedAccess,
  returnFromPi,
}

/** Notes a status report. Back online, the computer deletes what was removed while it was
 *  away and signs out what it could not then (settling never throws). */
export async function recordStatusReport(
  userId: string,
  deviceId: string,
  status: LocalRuntimeStatus,
  from?: RequestOrigin,
  deps = reportDeps,
): Promise<void> {
  await deps.record(userId, deviceId, status, from)
  settleReported(userId, deviceId, status, deps)
}

/** What a report lets the computer finish. It also runs when the report brings no new agents,
 *  so a removal or reset that kept failing is tried again instead of waiting for a reconnect. */
export function settleReported(
  userId: string,
  deviceId: string,
  status: LocalRuntimeStatus,
  deps = reportDeps,
): void {
  void deps.settleRemovals(userId, deviceId, status).catch(() => undefined)
  void deps.settleResets(userId, deviceId, status).catch(() => undefined)
  void deps.adoptAccess?.(userId, deviceId, status).catch(() => undefined)
  void deps.returnFromPi?.(userId, deviceId, status).catch(() => undefined)
}

export function defaultDependencies(): DeviceRuntimeRouteDependencies {
  return {
    getAgentDevice,
    holder: {
      bus: tunnelBus(),
      presence: runtimePresenceStore(),
      isMember: (userId, teamId) => outsideRequestReads(() => isActiveTeamMember(userId, teamId)),
      canOpen: (ownerUserId, deviceId, actorId, teamId) =>
        outsideRequestReads(() => canOpenDevice(ownerUserId, deviceId, actorId, teamId)),
      heartbeatMs: config.agent.tunnelHeartbeatMs,
      idleTimeoutMs: config.agent.tunnelIdleTimeoutMs,
      recordAgents: (userId, deviceId, status, from) =>
        recordStatusReport(userId, deviceId, status, from),
      settlePending: (userId, deviceId, status) => settleReported(userId, deviceId, status),
      connectionChanged: (userId, deviceId, online) => {
        void noteBoxPresence(userId, deviceId, getAgentDevice)
        void presenceChanged(userId, deviceId, online).catch(() => undefined)
        if (online) {
          void boxConnected(deviceId).catch((error: unknown) => {
            logError(
              'mexerica.sleep_review.presence_failed',
              error,
              { device_id: deviceId },
              'warn',
            )
          })
          void deliverWaitingAnswersOn(onDevice(userId, deviceId))
          // Mexerica (MEP-796): sends held for this computer look at their queue again.
          void wakeComputerWaits(userId, deviceId)
          void stopRevokedTurns(userId, deviceId).catch((error: unknown) => {
            logError('agent.revoked_turns.failed', error, { device_id: deviceId }, 'warn')
          })
        } else void noteBoxEviction(userId, deviceId, getAgentDevice)
      },
      // The computer stayed connected: every agent on it can run again. Not on connect, since a
      // sleeping computer's dark wake drops again before its agents could answer.
      connectionSteady: (userId, deviceId) => {
        void wakeMissedPosts(onDevice(userId, deviceId))
        void wakeComputerWaits(userId, deviceId)
      },
      recordMetrics: recordDeviceMetricSample,
    },
    listActivity: listLocalRuntimeActivity,
    conversationTitlesFor,
    getTeamMembers: (teamId) => getTeamMembers(teamId),
    signedIn: stillSignedIn,
  }
}

const deviceParam = z.object({ deviceId: z.string().trim().min(1).max(128) })
const activityQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  before: z
    .string()
    .max(100)
    .refine((value) => decodeActivityCursor(value) !== null, 'Invalid cursor')
    .optional(),
})

export function runtimeTunnelEvents(
  userId: string,
  deviceId: string,
  deps: TunnelHolderDeps,
  /** The app opening this tunnel, from `x-atlas-client`; recorded on its presence. */
  client?: string,
  /** The sign-in session that opened it: the tunnel opens only while it lives, and ends with it. */
  sessionId?: string,
  guardOptions?: Omit<Parameters<typeof guardSessionTunnel>[3], 'bus'>,
) {
  let tunnel: Promise<RuntimeTunnel | undefined> | undefined
  let socketClosed = false
  const opening = new AbortController()

  return {
    onOpen: (_event: Event, ws: WSContext) => {
      const raw = ws.raw as { getBufferedAmount?: () => number } | undefined
      let backlog = 0
      let ending = false
      const ended = (reason: SessionTunnelEnd) => {
        if (ending) return
        ending = true
        if (reason === 'revoked') ws.close(SESSION_TUNNEL_CLOSE_REVOKED, 'This sign-in was revoked')
        else ws.close(1011, 'Could not confirm this sign-in')
      }

      const guard = sessionId
        ? guardSessionTunnel(userId, sessionId, ended, {
            ...guardOptions,
            bus: deps.bus,
            signal: opening.signal,
          })
        : undefined

      tunnel = (guard ?? Promise.resolve<Partial<SessionTunnelGuard>>({ live: true }))
        .then(({ live, reason }) => {
          if (socketClosed) return undefined
          if (!live) {
            ended(reason ?? 'revoked')

            return undefined
          }

          return attachRuntimeTunnel(
            userId,
            deviceId,
            {
              send: (frame) => {
                backlog = Math.max(backlog, raw?.getBufferedAmount?.() ?? 0)
                ws.send(JSON.stringify(frame))
              },
              close: (code, reason) => {
                ws.close(code, reason)
              },
              backlog: () => backlog,
            },
            deps,
            client,
          )
        })
        .catch((error: unknown): undefined => {
          logError('agent.local_runtime.tunnel_open_failed', error, {
            user_id: userId,
            device_id: deviceId,
          })
          ws.close(1011, 'Could not open the runtime tunnel')
        })
    },
    onMessage: (event: MessageEvent) => {
      const frame: unknown = event.data

      if (typeof frame !== 'string' && !(frame instanceof ArrayBuffer)) return
      const data = typeof frame === 'string' ? frame : Buffer.from(frame)

      void tunnel?.then((attached) => {
        if (!socketClosed) attached?.receive(data)
      })
    },
    onClose: (event: CloseEvent) => {
      socketClosed = true
      opening.abort()
      void tunnel?.then((attached) => {
        attached?.closed(event.code, event.reason)
      })
    },
  }
}

export function createDeviceRuntimeRoutes(
  deps: DeviceRuntimeRouteDependencies = defaultDependencies(),
) {
  const routes = new Hono<{ Variables: AuthVariables }>()

  // A Box is no one's own computer: only its host, signed in with the Box's own device
  // credential (which the router admits on this tunnel alone), reaches its row here.
  async function requireOwnDevice(
    authorization: string | undefined,
    userId: string,
    deviceId: string,
  ): Promise<AgentDevice> {
    const device = await deps.getAgentDevice(userId, deviceId)

    if (!device || (device.box && !authorization?.startsWith(`Bearer ${DEVICE_CREDENTIAL_PREFIX}`)))
      throw new AppError(404, 'device_not_found', 'Device is not registered')

    return device
  }

  // Connecting only makes the computer reachable; only its owner can open streams on it.
  routes.get('/devices/:deviceId/runtime-tunnel', zv('param', deviceParam), async (c) => {
    const userId = c.get('userId')
    const { deviceId } = c.req.valid('param')

    const device = await requireOwnDevice(c.req.header('Authorization'), userId, deviceId)

    if (c.req.header('upgrade')?.toLowerCase() !== 'websocket')
      throw new AppError(426, 'upgrade_required', 'Connect with a WebSocket')
    // An app that was taken over asks back with ?reclaim=1; it gets the computer
    // only once the connection that took it over is gone.
    if (c.req.query('reclaim') === '1' && (await deps.holder.presence.get(userId, deviceId)))
      throw new AppError(409, 'device_held', 'Another connection holds this computer')

    const from = requestOrigin(c)
    const authorization = c.req.header('Authorization')
    const { recordAgents } = deps.holder
    const { signedIn } = deps
    // Read before the tunnel opens: a failed read is a failed connection, never a wrong answer.
    const pi = await piOnFor(userId)
    // Bounded: it is the caller's own text, kept only to tell one app version from another.
    const client = c.req.header('x-atlas-client')?.trim().slice(0, 80)

    return upgradeWebSocket(
      c as unknown as Context,
      runtimeTunnelEvents(
        userId,
        deviceId,
        {
          ...deps.holder,
          permitsPurpose: (teamId, purpose, internalExec) =>
            permitsManagedBrowserStream(device, teamId, purpose, internalExec),
          pi,
          // Seen from where this connection came from.
          ...(recordAgents
            ? { recordAgents: (owner, id, status) => recordAgents(owner, id, status, from) }
            : {}),
          // Checked again on sign-out and every few minutes; a revoked one closes the tunnel.
          ...(signedIn ? { signedIn: () => signedIn(authorization) } : {}),
        },
        client,
        c.get('sessionId'),
      ),
    )
  })

  routes.get(
    '/devices/:deviceId/runtime-activity',
    zv('param', deviceParam),
    zv('query', activityQuery),
    async (c) => {
      const userId = c.get('userId')
      const { deviceId } = c.req.valid('param')
      const { limit, before } = c.req.valid('query')

      await requireOwnDevice(c.req.header('Authorization'), userId, deviceId)
      const page = await deps.listActivity(userId, deviceId, {
        limit,
        ...(before ? { cursor: before } : {}),
      })
      const teamIds = [...new Set(page.entries.map((entry) => entry.teamId))]
      const [titles, rosters] = await Promise.all([
        deps.conversationTitlesFor([...new Set(page.entries.map((entry) => entry.sessionId))]),
        Promise.all(teamIds.map((teamId) => deps.getTeamMembers(teamId))),
      ])
      const names = new Map(
        rosters.flat().map((member) => [member.id, member.name || member.username || member.email]),
      )

      return c.json({
        entries: page.entries.map((entry) => ({
          id: entry._id?.toHexString() ?? `${entry.sessionId}:${entry.lastServedAt.toISOString()}`,
          teamId: entry.teamId,
          sessionId: entry.sessionId,
          conversationTitle: titles.get(entry.sessionId) ?? null,
          actorUserId: entry.lastActorUserId,
          actorName: names.get(entry.lastActorUserId) ?? null,
          firstServedAt: entry.firstServedAt.toISOString(),
          lastServedAt: entry.lastServedAt.toISOString(),
          turns: entry.turns,
        })),
        nextCursor: page.nextCursor,
      })
    },
  )

  return routes
}

agent.route('/', createDeviceRuntimeRoutes())
