// Routes for device apps (MEP-194), announced on /agent/mexerica-device-apps/capabilities. An app
// asks before showing anything; a server without them answers 404 and the app shows nothing new.
// The grants are the person's own: set in the app with their session, never by a token or a bot.
import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'
import { z } from 'zod'

import { config } from '@/config'
import { getConversation } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { logEvent } from '@/lib/observability'
import { isTeamIdShape } from '@/lib/team-id'

import { listAccountDevices } from './account-devices'
import { busDeviceAppBodyRelay } from './bodies'
import { mongoDeviceAppCardStore } from './cards'
import { readDeviceStatus } from './device-status'
import { deviceAppHosts } from './devices'
import { mongoDeviceAppGrantStore } from './grants'
import { mountInstallationRoutes } from './installation-routes'
import { mongoDeviceAppInstallationStore } from './installations'
import { turnStillLive } from './live-turn'
import { mongoPendingCallStore } from './pending'
import { listPersonalComputers } from './personal-computers'
import { READY_DEVICE_APPS } from './policy'
import {
  ACCOUNT_DEVICES_VERSION,
  DEVICE_APP_IDS,
  DEVICE_APP_INSTALLATIONS_VERSION,
  DEVICE_APPS_VERSION,
  DEVICE_STATUS_VERSION,
  PERSONAL_COMPUTERS_VERSION,
  SKYBERGA_CHAT_VERSION,
} from './types'

import type { DeviceAppCardStore } from './cards'
import type { DeviceAppHost } from './devices'
import type { DeviceAppGrantStore } from './grants'
import type { InstallationRouteDeps } from './installation-routes'
import type { DeviceAppOffer, DeviceAppsAnnouncement } from './types'
import type { MexericaDeviceAppsSettings } from '@/config/mexerica-device-apps'
import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

/** What this server supports, present only when on: an old app reads none of it. */
export function deviceAppsCapabilities(
  settings: Pick<MexericaDeviceAppsSettings, 'enabled'>,
  ready: readonly DeviceAppOffer[] = READY_DEVICE_APPS,
): { deviceApps?: DeviceAppsAnnouncement } {
  if (!settings.enabled) return {}

  return {
    deviceApps: {
      version: DEVICE_APPS_VERSION,
      installations: DEVICE_APP_INSTALLATIONS_VERSION,
      personalComputers: PERSONAL_COMPUTERS_VERSION,
      accountDevices: ACCOUNT_DEVICES_VERSION,
      deviceStatus: DEVICE_STATUS_VERSION,
      skybergaChat: SKYBERGA_CHAT_VERSION,
      apps: ready.map((offer) => ({ ...offer, platforms: [...offer.platforms] })),
    },
  }
}

export type DeviceAppsRouteDeps = InstallationRouteDeps & {
  settings: () => MexericaDeviceAppsSettings
  ready: readonly DeviceAppOffer[]
  store: () => DeviceAppGrantStore
  hosts: (userId: string) => Promise<DeviceAppHost[]>
  /** The team of the bot's conversation when this person owns it, else null. */
  ownBot: (botId: string, userId: string) => Promise<{ teamId: string } | null>
  cards: () => DeviceAppCardStore
  now: () => Date
  deviceStatus: typeof readDeviceStatus
}

const liveDeps: DeviceAppsRouteDeps = {
  settings: () => config.mexericaDeviceApps,
  ready: READY_DEVICE_APPS,
  store: mongoDeviceAppGrantStore,
  hosts: (userId) => deviceAppHosts(userId),
  ownBot: async (botId, userId) => {
    const conversation = await getConversation(botId, userId)

    return conversation?.userId === userId ? { teamId: conversation.teamId ?? '' } : null
  },
  cards: mongoDeviceAppCardStore,
  now: () => new Date(),
  deviceStatus: readDeviceStatus,
  installations: mongoDeviceAppInstallationStore,
  pending: mongoPendingCallStore,
  bodies: busDeviceAppBodyRelay,
  member: async (userId, teamId) => Boolean(await getTeamMembership(userId, teamId)),
  turnLive: (turn) => turnStillLive(turn),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  pollMs: 1000,
}

const requireSignedInPerson = createMiddleware<{ Variables: AuthVariables }>(async (c, next) => {
  if (
    !c.get('sessionId') ||
    c.get('cliToken') ||
    c.get('agentRun') ||
    c.get('previewConversationOwnerUserId')
  )
    throw new AppError(403, 'session_required', 'Sign in to the app to change this')
  await next()
})

const grantBody = z
  .object({
    botId: z.string().min(1).max(200),
    deviceId: z.string().min(1).max(200),
    app: z.enum(DEVICE_APP_IDS),
    access: z.enum(['none', 'read', 'readWrite']),
  })
  .strict()

const decisionBody = z.object({ decision: z.enum(['approve', 'reject']) }).strict()

export function createDeviceAppsRoutes(overrides: Partial<DeviceAppsRouteDeps> = {}) {
  const deps = { ...liveDeps, ...overrides }
  const app = new Hono<{ Variables: AuthVariables }>()
  const available = () => {
    if (!deps.settings().enabled)
      throw new AppError(404, 'mexerica_device_apps_disabled', 'This server does not support this')
  }

  app.get('/mexerica-device-apps/capabilities', (c) =>
    c.json(deviceAppsCapabilities(deps.settings(), deps.ready)),
  )

  /** The person asking, once they are known to still belong to the team they ask from. */
  const personInTeam = async (c: Context<{ Variables: AuthVariables }>) => {
    c.header('Cache-Control', 'no-store')
    available()
    const teamId = c.req.query('teamId')
    const userId = c.get('userId')

    if (!teamId || !isTeamIdShape(teamId))
      throw new AppError(400, 'invalid_request', 'teamId must be a valid team id')
    if (!(await deps.member(userId, teamId)))
      throw new AppError(403, 'forbidden', 'You are not a member of this team')

    return userId
  }

  app.get('/mexerica-device-apps/personal-computers', requireSignedInPerson, async (c) =>
    c.json({ computers: await listPersonalComputers(await personInTeam(c)) }),
  )

  app.get('/mexerica-device-apps/account-devices', requireSignedInPerson, async (c) => {
    const userId = await personInTeam(c)

    return c.json({
      devices: await listAccountDevices(
        { userId, sessionId: c.get('sessionId') ?? '' },
        {
          ready: deps.ready,
          installations: (id) => deps.installations().list(id),
          now: deps.now(),
        },
      ),
    })
  })

  /** One of the person's own Macs, asked now; any other device is not found, whoever owns it. */
  app.get('/mexerica-device-apps/device-status', requireSignedInPerson, async (c) => {
    const userId = await personInTeam(c)
    const teamId = c.req.query('teamId') ?? ''
    const deviceId = c.req.query('deviceId') ?? ''
    const ownMac = async () =>
      (await deps.hosts(userId)).some((h) => h.deviceId === deviceId && h.platform === 'macos')

    if (!(await ownMac())) throw new AppError(404, 'device_not_found', 'Device not found')

    return c.json(
      await deps.deviceStatus(
        { userId, teamId, deviceId },
        async () => (await ownMac()) && (await deps.member(userId, teamId)),
        deps.ready,
      ),
    )
  })

  app.get('/mexerica-device-apps/grants', requireSignedInPerson, async (c) => {
    available()
    const botId = c.req.query('botId')
    const grants = await deps.store().list(c.get('userId'), botId === '' ? undefined : botId)

    c.header('Cache-Control', 'no-store')

    return c.json({
      grants: grants.map(({ botId: bot, deviceId, app: id, access }) => ({
        botId: bot,
        deviceId,
        app: id,
        access,
      })),
    })
  })

  app.put('/mexerica-device-apps/grants', requireSignedInPerson, async (c) => {
    available()
    const body = grantBody.safeParse(await c.req.json().catch(() => null))

    if (!body.success) throw new AppError(400, 'invalid_request', 'Invalid request')
    const { botId, deviceId, app: id, access } = body.data
    const userId = c.get('userId')
    const offer = deps.ready.find((o) => o.app === id)

    if (!offer) throw new AppError(404, 'device_app_unavailable', 'This app is not available')
    if (access === 'readWrite' && !offer.write)
      throw new AppError(400, 'device_app_read_only', 'This app can only be read here')
    const bot = await deps.ownBot(botId, userId)

    if (!bot) throw new AppError(404, 'not_found', 'Bot not found')
    const host = (await deps.hosts(userId)).find((h) => h.deviceId === deviceId)

    if (!host || !offer.platforms.includes(host.platform))
      throw new AppError(404, 'device_not_found', 'Device not found')
    await deps
      .store()
      .set(
        { userId, teamId: bot.teamId, botId, deviceId, app: id },
        access === 'none' ? null : access,
      )
    logEvent('info', 'mexerica.device_app.grant', { session_id: botId, app: id, access })

    return c.json({ botId, deviceId, app: id, access })
  })

  // The person answers a device app card here, and only here: never a token, run or runtime.
  app.post('/mexerica-device-apps/cards/:cardId/decision', requireSignedInPerson, async (c) => {
    available()
    const body = decisionBody.safeParse(await c.req.json().catch(() => null))
    const cardId = c.req.param('cardId')

    if (!body.success || cardId.length > 100)
      throw new AppError(400, 'invalid_request', 'Invalid request')
    const taken = await deps
      .cards()
      .decide(cardId, c.get('userId'), body.data.decision === 'approve', deps.now())

    if (!taken) throw new AppError(409, 'device_app_card_closed', 'This card is no longer open')

    return c.json({ ok: true })
  })

  mountInstallationRoutes(app, requireSignedInPerson, available, deps)

  return app
}
