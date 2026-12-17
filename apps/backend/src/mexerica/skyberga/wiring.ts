// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 350] -- Keep Skyberga HTTP routes and tool module wiring in one owner. */
import { randomUUID } from 'node:crypto'
import type { Hono } from 'hono'
import { createLiveSessionHandler } from '@/skyberga/live/live-session'
import { config } from '@/config'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { ConversationTeamAuthVariables } from '@/routes/teams/conversation-auth'
import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'
import { toolError, toolResult } from '@/lib/mcp/protocol'
import {
  isBrowserStartOrigin,
  isPreparedBrowser,
  isSkybergaGrant,
} from '../../../../../packages/skyberga/src/v1.3.ts'
import type { SkybergaGrant } from '../../../../../packages/skyberga/src/v1.3.ts'
import { handleSkybergaInk, inkToolDefinition } from './ink-tool'
import { sameGrant, sameOwner } from './session-grant'
import type { SessionOwner } from './session-grant'
import { createSkybergaPolicy } from './session-policy'
import { createSkybergaTools, skybergaTools } from './tools'
import { createSkybergaDecideHandler, cloudConfigured } from './jev-decide'

type Context = PreviewToolContext
type Link = (
  ctx: Context,
  device: string | undefined,
) => Promise<{
  owner: SessionOwner
  request: (op: string, fields?: Record<string, unknown>) => Promise<unknown>
} | null>
const enabled = () => config.mexericaSkyberga.enabled

// Never accept grants from tool arguments. Resolve the owner's selected computer on each turn.
const connect: Link = async (ctx, device) => {
  if (!enabled() || (ctx.conversationOwnerUserId && ctx.conversationOwnerUserId !== ctx.userId))
    return null
  const { resolveAvailableLocalExecDevices } =
    await import('@/lib/claude-code-preview/preview-tools/local-exec')
  const { assertConversationSendable } = await import('@/routes/agent/team-scope')
  const { isActiveTeamMember } = await import('@/lib/agent/devices/store')
  const { requestInstances } = await import('@/lib/agent/devices/local-runtime/instances')
  const { userId, teamId, sessionId: conversationId } = ctx
  const devices = async () =>
    (await resolveAvailableLocalExecDevices(ctx)).filter((d) => !d.box && d.ownerUserId === userId)
  const list = await devices()
  const deviceId = device ?? (list.length === 1 ? list[0]?.deviceId : undefined)

  if (!deviceId || !list.some((d) => d.deviceId === deviceId)) return null
  const owner = { userId, deviceId, conversationId }

  return {
    owner,
    async request(op, fields = {}) {
      if (
        !enabled() ||
        !(await isActiveTeamMember(userId, teamId)) ||
        !(await assertConversationSendable(conversationId, userId, teamId)) ||
        !(await devices()).some((d) => d.deviceId === deviceId)
      )
        throw new Error('Skyberga unavailable')
      const reply = await requestInstances(
        { userId, actorId: userId, deviceId, teamId },
        { method: 'skyberga', op, owner, teamId, ...fields },
        { timeoutMs: op === 'run' ? 35000 : op === 'prepareBrowser' ? 15000 : 3000 },
      )

      return reply.skyberga
    },
  }
}

type Device = NonNullable<Awaited<ReturnType<Link>>>
async function status(link: Device, expected?: SkybergaGrant) {
  const reply = (await link.request('status')) as {
    grant?: unknown
    cloudConsent?: unknown
    contractVersion?: unknown
    inkEnabled?: unknown
  } | null
  const grant = reply?.grant

  return isSkybergaGrant(grant) &&
    sameOwner(link.owner, grant) &&
    (!expected || sameGrant(grant, expected))
    ? {
        grant,
        consent: reply?.cloudConsent === true,
        contractVersion: typeof reply?.contractVersion === 'string' ? reply.contractVersion : '1.4',
        inkEnabled: reply?.inkEnabled === true,
      }
    : null
}
type App = Hono<{ Variables: TeamAuthVariables & ConversationTeamAuthVariables }>
export function registerSkybergaRoutes(app: App, on = enabled, open: Link = connect) {
  if (!on()) return
  // The main process checks the feature and device selection before opening a session.
  app.get('/skyberga/status', async (c) => {
    if (!on()) return c.notFound()
    if (!c.get('sessionId') || c.get('cliToken') || c.get('agentRun') || c.get('conversationAgent'))
      return c.body(null, 403)
    const { deviceId, conversationId } = c.req.query()

    if (!deviceId || !conversationId) return c.body(null, 400)
    const link = await open(
      { teamId: c.get('teamId'), userId: c.get('userId'), sessionId: conversationId, locale: 'en' },
      deviceId,
    )

    if (!link || typeof (await link.request('locked')) !== 'boolean') return c.body(null, 403)
    c.header('Cache-Control', 'no-store')

    return c.json({ enabled: true, cloud: cloudConfigured() })
  })
  app.post('/skyberga/live/session', (c) => {
    if (!on()) return c.notFound()
    if (!c.get('sessionId') || c.get('cliToken') || c.get('agentRun') || c.get('conversationAgent'))
      return c.body(null, 403)
    const teamId = c.get('teamId')
    const userId = c.get('userId')
    const handle = createLiveSessionHandler({
      enabled: on,
      key: (provider) => config.mexericaSkyberga.liveKeys[provider],
      authorize: async (grant, liveConfig, claim, streamId) => {
        if (grant.userId !== userId) return false
        const link = await open(
          { teamId, userId, sessionId: grant.conversationId, locale: 'en' },
          grant.deviceId,
        )

        return (
          !!link &&
          sameOwner(link.owner, grant) &&
          (await link.request(claim ? 'live-mint' : 'live-status', {
            grant,
            config: liveConfig,
            streamId,
          })) === true
        )
      },
    })

    return handle(c.req.raw)
  })
  app.post('/skyberga/decide', async (c) => {
    if (!on()) return c.notFound()
    if (!c.get('sessionId') || c.get('cliToken') || c.get('agentRun') || c.get('conversationAgent'))
      return c.body(null, 403)
    const userId = c.get('userId')
    const decide = createSkybergaDecideHandler({
      enabled: on,
      authenticate: async (teamId, _request, grant) => {
        if (grant.userId !== userId) return null
        const link = await open(
          { teamId, userId, sessionId: grant.conversationId, locale: 'en' },
          grant.deviceId,
        )

        if (!link) return null

        return {
          owner: link.owner,
          authorize: async (value) => {
            const live = await status(link, value)

            return { active: !!live, consent: live?.consent === true }
          },
        }
      },
    })

    return decide(c.get('teamId'), c.req.raw)
  })
}

// Only the selected device can supply the initial PID, window and tab.
async function prepareBrowser(link: Device, grant: SkybergaGrant, args: Record<string, unknown>) {
  const page = args.args

  if (
    grant.mode === 'show' ||
    Object.keys(args).length !== 2 ||
    !page ||
    typeof page !== 'object' ||
    Object.keys(page).length !== 1 ||
    !Object.hasOwn(page, 'url')
  )
    return null
  const url: unknown = Reflect.get(page, 'url')

  if (typeof url !== 'string' || !url.endsWith('/')) return null
  const origin = url.slice(0, -1)

  if (!isBrowserStartOrigin(origin)) return null
  const bound = await link.request('prepareBrowser', { grant, origin })

  return isPreparedBrowser(bound) && bound.browser.origin === origin ? bound : null
}

export function skybergaModules(
  on = enabled,
  open: Link = connect,
  inkOn: () => boolean = () => false,
): (() => Promise<PreviewToolModule>)[] {
  if (!on()) return []
  const definitions = Object.entries(skybergaTools).map(([name, { description, actions }]) => ({
    name,
    description,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: name === 'skyberga_browser' ? ['action', 'args'] : ['action', 'target', 'args'],
      properties: {
        action: { type: 'string', enum: actions },
        target: { type: 'object', description: 'Current redacted Skyberga OverlayTarget' },
        args: { type: 'object' },
        browser: { type: 'object' },
        device: { type: 'string' },
      },
    },
  }))

  const allDefinitions = inkOn() ? [...definitions, inkToolDefinition] : definitions

  return [
    async () => ({
      definitions: allDefinitions,
      handlers: (ctx) => ({
        ...Object.fromEntries(
          definitions.map(({ name }) => [
            name,
            async (raw: Record<string, unknown>) => {
              const { device, ...args } = raw

              if (
                !on() ||
                !ctx.turnKey ||
                (ctx.turnOrigin && ctx.turnOrigin !== 'user') ||
                (device !== undefined && typeof device !== 'string') ||
                'grant' in args ||
                'requestId' in args
              )
                return toolError('policy_denied')
              try {
                const link = await open(ctx, device)
                const live = link && (await status(link))

                if (!link || !live) return toolError('policy_denied')
                const initial =
                  name === 'skyberga_browser' &&
                  args.action === 'browser_navigate' &&
                  !('target' in args) &&
                  !('browser' in args)
                const bound = initial ? await prepareBrowser(link, live.grant, args) : null

                if (initial && !bound) return toolError('policy_denied')
                if (
                  args.browser &&
                  typeof args.browser === 'object' &&
                  Reflect.get(args.browser, 'url') === 'about:blank'
                )
                  return toolError('policy_denied')
                const authorize = async (_owner: SessionOwner, grant: SkybergaGrant) =>
                  !!(await status(link, grant))
                const policy = createSkybergaPolicy({
                  enabled: on,
                  authorize,
                  localGate: (_, request) => link.request('gate', { request }),
                })
                const execute = createSkybergaTools({
                  enabled: on,
                  policy,
                  authorize: (owner, intent) => authorize(owner, intent.grant),
                  browserAllowed: async (_, browser) =>
                    (await link.request('browser', { browser, grant: live.grant })) === true,
                  // The device records the read synchronously inside runtime.submit before doing any work.
                  markSurfaceRead: () => {},
                  run: (_, intent, turnId) => link.request('run', { intent, turnId }),
                })
                const result = await execute(
                  link.owner,
                  name,
                  {
                    browser: null,
                    ...args,
                    ...(bound && { target: bound.target, browser: bound.browser }),
                    grant: live.grant,
                    requestId: randomUUID(),
                  },
                  ctx.turnKey,
                  AbortSignal.timeout(45000),
                )

                if (!('status' in result)) return toolError(result.error)
                if (bound && result.status === 'completed')
                  return toolResult({
                    ...result,
                    target: bound.target,
                    browser: { ...bound.browser, url: bound.browser.origin + '/' },
                  })

                return toolResult(result)
              } catch {
                return toolError('comm_error')
              }
            },
          ]),
        ),
        ...(inkOn()
          ? {
              skyberga_ink: (raw: Record<string, unknown>) =>
                handleSkybergaInk({
                  raw,
                  ctx,
                  enabled: on,
                  inkEnabled: inkOn,
                  resolveLink: async (toolCtx, device) => {
                    const link = await open(toolCtx, device)
                    const live = link && (await status(link))

                    return link && live ? { ...live, request: link.request } : null
                  },
                }),
            }
          : {}),
      }),
    }),
  ]
}
