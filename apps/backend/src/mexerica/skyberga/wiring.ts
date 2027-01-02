// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 372] -- Keep Skyberga HTTP routes and tool module wiring in one owner. */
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
import { readAttestedOwnerRequest } from '@/mexerica/berga/request-source'
import { isSkybergaGrant } from '../../../../../packages/skyberga/src/v1.3.ts'
import type { LocalAgentRef } from '@/lib/agent/devices/local-runtime/address'
import type { SkybergaGrant } from '../../../../../packages/skyberga/src/v1.3.ts'
import { registerSkybergaChatRoutes } from './chat-routes'
import { registerWatchRoutes } from './watch-routes'
import { handleSkybergaInk, inkToolDefinition } from './ink-tool'
import { handleSkybergaSteps, stepsToolDefinition } from './steps-tool'
import { answersByItsMaker, seerOf } from './seen-picture'
import { status } from './session-status'
import type { Closed } from './session-status'
import { sameGrant, sameOwner } from './session-grant'
import type { SessionOwner } from './session-grant'
import { createSkybergaPolicy } from './session-policy'
import { mayShowResult, resultMessage } from './step-result'
import { createSkybergaTools, markSkybergaRead, prepareBrowser, skybergaTools } from './tools'
import {
  registerVoiceVaultRoutes,
  skybergaVoiceVault,
  voiceVaultEnabled,
} from './voice-vault-routes'

type Context = PreviewToolContext
export type SkybergaRouteEnv = { Variables: TeamAuthVariables & ConversationTeamAuthVariables }
type Link = (
  ctx: Context,
  device: string | undefined,
) => Promise<{
  owner: SessionOwner
  request: (op: string, fields?: Record<string, unknown>) => Promise<unknown>
} | null>
const enabled = () => config.mexericaSkyberga.enabled
const TIMEOUTS_MS: Record<string, number> = {
  run: 35_000,
  prepareBrowser: 15_000,
  steps: 10_000,
  'steps-wait': 25_000,
  countdown: 50_000,
  'open-download': 15_000,
}

/** Neither a cloud computer nor one that only lends itself to agents. */
async function ownComputer(userId: string, ref: LocalAgentRef) {
  if (ref.userId !== userId) return false
  const { getAgentDevice } = await import('@/lib/agent/devices/store')
  const { agentOnlyComputer } = await import('@/mexerica/managed-browser/policy')
  const device = await getAgentDevice(userId, ref.deviceId)

  return !!device && !device.box && !agentOnlyComputer(device)
}

async function reportedAgent(ref: LocalAgentRef) {
  const { reportedLocalAgent } = await import('@/lib/claude-code-preview/local-runtime-catalog')
  const { presenceOf } = await import('@/mexerica/calm-shutdown/moving')

  return reportedLocalAgent((await presenceOf(ref.userId, ref.deviceId))?.status, ref)
}

async function sendableConversation(conversationId: string, userId: string, teamId: string) {
  const { assertConversationSendable } = await import('@/routes/agent/team-scope')

  return assertConversationSendable(conversationId, userId, teamId)
}

// Never accept grants from tool arguments. Resolve the owner's selected computer on each turn.
export const connect: Link = async (ctx, device) => {
  if (!enabled() || (ctx.conversationOwnerUserId && ctx.conversationOwnerUserId !== ctx.userId))
    return null
  const { resolveAvailableLocalExecDevices } =
    await import('@/lib/claude-code-preview/preview-tools/local-exec')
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
      if (!enabled() || !(await isActiveTeamMember(userId, teamId)))
        throw new Error('Skyberga unavailable')
      const chat = await sendableConversation(conversationId, userId, teamId)

      const mine = await devices()

      if (!chat || !mine.some((d) => d.deviceId === deviceId))
        throw new Error('Skyberga unavailable')
      if (op === 'result-access') return mayShowResult(ctx, chat, fields.messageId)
      const messageId =
        op === 'steps-result' || (op === 'steps' && fields.stepResult === 1)
          ? resultMessage(ctx, chat)
          : undefined

      if (op === 'steps-result' && !messageId) return null
      const service = op === 'steps' ? seerOf(ctx, chat) : null
      const known =
        service && (await answersByItsMaker(chat, (ref) => ownComputer(userId, ref), reportedAgent))
      const seer = known ? service : null
      const reply = await requestInstances(
        { userId, actorId: userId, deviceId, teamId },
        {
          method: 'skyberga',
          op,
          owner,
          teamId,
          ...fields,
          ...(messageId && { messageId }),
          ...(seer && { seer }),
        },
        { timeoutMs: TIMEOUTS_MS[op] ?? 3000 },
      )

      return reply.skyberga
    },
  }
}

type Device = NonNullable<Awaited<ReturnType<Link>>>
type App = Hono<SkybergaRouteEnv>
export function registerSkybergaRoutes(app: App, on = enabled, open: Link = connect) {
  if (!on()) return
  const liveOn = () => on() && config.mexericaSkyberga.live

  registerSkybergaChatRoutes(app, on)
  registerWatchRoutes(app, on)
  registerVoiceVaultRoutes(
    app,
    skybergaVoiceVault(liveOn, sendableConversation, async ({ teamId, userId }, op, proof) => {
      const { grant } = proof

      if (grant.userId !== userId) return false
      const link = await open(
        { teamId, userId, sessionId: grant.conversationId, locale: 'en' },
        grant.deviceId,
      )

      return (
        link !== null && sameOwner(link.owner, grant) && (await link.request(op, proof)) === true
      )
    }),
  )

  // The main process checks the feature and device selection before opening a session.
  app.get('/skyberga/status', async (c) => {
    if (!on()) return c.notFound()
    if (!c.get('sessionId') || c.get('cliToken') || c.get('agentRun') || c.get('conversationAgent'))
      return c.body(null, 403)
    const { deviceId, conversationId, resultFor } = c.req.query()

    if (!deviceId || !conversationId) return c.body(null, 400)
    const link = await open(
      { teamId: c.get('teamId'), userId: c.get('userId'), sessionId: conversationId, locale: 'en' },
      deviceId,
    )

    c.header('Cache-Control', 'no-store')
    if (resultFor !== undefined)
      return (await link?.request('result-access', { messageId: resultFor }).catch(() => false)) ===
        true
        ? c.json({ stepResult: 1 })
        : c.body(null, 403)
    if (!link || typeof (await link.request('locked')) !== 'boolean') return c.body(null, 403)

    return c.json({
      enabled: true,
      cloud: false,
      liveProviders: liveOn() ? config.mexericaSkyberga.liveProviders : [],
      ...(liveOn() && voiceVaultEnabled() && { voiceVaultWebRTC: 1 }),
    })
  })
  app.post('/skyberga/live/session', (c) => {
    if (!liveOn()) return c.notFound()
    if (!c.get('sessionId') || c.get('cliToken') || c.get('agentRun') || c.get('conversationAgent'))
      return c.body(null, 403)
    const teamId = c.get('teamId')
    const userId = c.get('userId')
    const handle = createLiveSessionHandler({
      enabled: liveOn,
      key: (provider) =>
        config.mexericaSkyberga.liveProviders.includes(provider)
          ? config.mexericaSkyberga.liveKeys[provider]
          : undefined,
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
  app.post('/skyberga/decide', (c) => c.notFound())
}

export function skybergaModules(
  on = enabled,
  open: Link = connect,
  mark = markSkybergaRead,
  inkOn: () => boolean = on,
  wait?: (ms: number) => Promise<unknown>,
  readInkRequest = readAttestedOwnerRequest,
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

  const allDefinitions = [
    ...definitions,
    stepsToolDefinition,
    ...(inkOn() ? [inkToolDefinition] : []),
  ]
  const resolveLink = async (toolCtx: Context, device: string | undefined, closed?: Closed) => {
    const link = await open(toolCtx, device)

    if (!link) return undefined
    const live = await status(link, undefined, closed)

    return live ? { ...live, request: link.request } : null
  }

  return [
    async () => ({
      // The isolated browser can open a page but gives no reading of it back, so no Bot is offered it:
      // the person's own Chrome and the browser pane do the same work and return the page.
      definitions: allDefinitions.filter(({ name }) => name !== 'skyberga_browser'),
      handlers: (ctx) => ({
        ...Object.fromEntries(
          definitions.map(({ name }) => [
            name,
            async (raw: Record<string, unknown>) => {
              const { device, ...args } = raw

              if (
                !on() ||
                !ctx.turnKey ||
                ctx.turnOrigin !== 'user' ||
                ctx.turnHuman !== true ||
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
                const turn = ctx.turnKey
                const bound = initial
                  ? await prepareBrowser(link, live.grant, args, () => mark(ctx, turn))
                  : null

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
                  markSurfaceRead: (_, turnId) => (initial ? undefined : mark(ctx, turnId)),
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
        skyberga_steps: (raw: Record<string, unknown>) =>
          handleSkybergaSteps({ raw, ctx, enabled: on, resolveLink, open, mark, wait }),
        ...(inkOn()
          ? {
              skyberga_ink: (raw: Record<string, unknown>) =>
                handleSkybergaInk({
                  raw,
                  ctx,
                  enabled: on,
                  inkEnabled: inkOn,
                  readRequest: readInkRequest,
                  resolveLink,
                }),
            }
          : {}),
      }),
    }),
  ]
}
