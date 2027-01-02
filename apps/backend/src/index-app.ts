// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the origin's file plus the Mexerica changes */
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { requestId } from 'hono/request-id'
import { trimTrailingSlash } from 'hono/trailing-slash'

import { config } from '@/config'
import openApiDocument from '@/generated/api/openapi.json'
import { configureTurnRunner } from '@/lib/agent/turn-runner'
import { errorHandler, notFoundHandler } from '@/lib/errors'
import { createMexericaAiRoutes } from '@/mexerica/ai-gateway-routes'
import { createCloudAgentRoutes } from '@/mexerica/cloud-agent/routes'
import { createCloudSaleSimulatorRoutes } from '@/mexerica/cloud-sale-simulator/routes'
import { cloudSaleWiring } from '@/mexerica/cloud-sale-simulator/wiring'
import { createCloudSaleEventRoutes } from '@/mexerica/cloud-sale/event-routes'
import { cloudSaleEnabled, cloudSaleRuntime } from '@/mexerica/cloud-sale/runtime'
import { startCloudSaleWorker } from '@/mexerica/cloud-sale/worker'
import {
  startAutopilotScheduler,
  stopAutopilotScheduler,
} from '@/mexerica/berga/autopilot-scheduler'
import { startCouncilWorker, stopCouncilWorker } from '@/mexerica/berga/council/worker'
import { noteBergaRunEnd } from '@/mexerica/berga/run-crash-hook'
import { createBotBridge, GROK_BRIDGE_PATH } from '@/mexerica/bot-bridge/routes'
import { retryBridgeStartup, startBridgeSweeps } from '@/mexerica/bot-bridge/sweeps'
import { createBotStorageObjectRoutes } from '@/mexerica/bot-storage/routes'
import { GUEST_FOLDER_PATH } from '@/mexerica/guest-folders/contract'
import { createGuestFolderPages } from '@/mexerica/guest-folders/pages'
import { createPageOpenerRoutes } from '@/mexerica/pages/opener'
import { startPlanBoxSweep } from '@/mexerica/box-idle/plan-sweep'
import { startIdleBoxSweep } from '@/mexerica/box-idle/sweep'
import { startCloudWorkSweep } from '@/mexerica/cloud-work/sweep'
import { calendlyHookRoutes, createCalendlyNoticeRoutes } from '@/mexerica/calendly/hook-routes'
import { createChatSettingsRoutes } from '@/mexerica/chat-settings/routes'
import { createChatSummaryRoutes } from '@/mexerica/chat-summary/routes'
import { APPROVED_CARD } from '@/mexerica/instruction-versions/source'
import { hearChromeStops } from '@/mexerica/chrome-extension/hold'
import { createChromeExtensionRoutes } from '@/mexerica/chrome-extension/routes'
import { createXBotRoutes } from '@/mexerica/x-bot/routes'
import { isInstanceAdmin, webAdminCheck } from '@/mexerica/x-bot/web-admin'
import { startComposioCatalogRefresh } from '@/mexerica/composio-catalog-refresh'
import { startModelCatalogRefresh } from '@/mexerica/model-catalog/refresh'
import { startConversationFileMoveSweep } from '@/mexerica/conversation-move/carry-files'
import { createComposioCatalogRoutes } from '@/mexerica/composio-catalog-routes'
import { composioConnectionRoutes } from '@/mexerica/composio-connection-routes'
import { officialMcpRoutes } from '@/mexerica/official-mcp/routes'
import { googleCalendarRoutes } from '@/mexerica/google-calendar/routes'
import { todoistRoutes } from '@/mexerica/todoist/routes'
import { personalInboxRoutes } from '@/mexerica/personal-inbox/routes'
import { startComputerWaitSweep } from '@/mexerica/computer-wait/delivery'
import { setupComputerWaitReceipts } from '@/routes/agent/chat-computer-wait-receipt'
import { resolveVerifiedTeamId } from '@/routes/agent/team-scope'
import { createConnectionPolicyRoutes } from '@/mexerica/connection-policy-routes'
import { runtimeCallerScope } from '@/mexerica/device-apps/runtime-caller'
import { clientIp } from '@/lib/request-origin'
import { createPublicBotsGuestTurnRoutes } from '@/mexerica/guest-turn'
import { renameGuideBots } from '@/mexerica/guide-bot-name'
import { loadIdleCompactionPriorMessages } from '@/mexerica/idle-compaction/service'
import {
  startIdleCompactionSweeper,
  stopIdleCompactionSweeper,
} from '@/mexerica/idle-compaction/sweeper'
import { startKeptDeliveriesSweep, stopKeptDeliveriesSweep } from '@/mexerica/kept-deliveries/sweep'
import { startOwedWakesSweep, stopOwedWakesSweep } from '@/mexerica/owed-wakes/sweep'
import { startIdleReplaySweeper } from '@/mexerica/idle-replay/sweeper'
import { createInitiativeRoutes } from '@/mexerica/bot-initiative/routes'
import { startInitiativeSweeper, stopInitiativeSweeper } from '@/mexerica/bot-initiative/sweeper'
import { startLoopSweeper, stopLoopSweeper } from '@/mexerica/loops/sweeper'
import { startFollowUpSweeper, stopFollowUpSweeper } from '@/mexerica/mail/follow-up-sweeper'
import { startIssueSyncSweeper, stopIssueSyncSweeper } from '@/mexerica/project-issues/sync-sweeper'
import { startVaultOpeningSweep, stopVaultOpeningSweep } from '@/mexerica/vault-openings/sweep'
import { startWorkflowSweeper, stopWorkflowSweeper } from '@/mexerica/workflows/sweeper'
import { projectDataDeps } from '@/mexerica/projects/cleanup'
import {
  startProjectDeletionSweeper,
  stopProjectDeletionSweeper,
} from '@/mexerica/projects/deletion'
import { startProjectWikiJobs, stopProjectWikiJobs } from '@/mexerica/projects/wiki/due'
import { ISSUER_PATH, RESOURCE_PATH } from '@/mexerica/external-mcp/contract'
import { createExternalMcp } from '@/mexerica/external-mcp/routes'
import { createMcpCallAuditRoutes } from '@/mexerica/mcp-call-audit/routes'
import { OPENAI_ASYNC_PATH } from '@/mexerica/openai-async/privacy'
import { createOpenAIAsyncRoutes } from '@/mexerica/openai-async/routes'
import { createMailRoutes } from '@/mexerica/mail/routes'
import { createPluginRoutes, requirePerson, startPluginWorker } from '@/mexerica/plugins/routes'
import { setVoiceApp } from '@/mexerica/voice/relay/app-side'
import { createPrivateRoomRoutes } from '@/mexerica/private-rooms/routes'
import { createReservedBotRoutes } from '@/routes/mexerica-reserved'
import { createSpecialistRoutes } from '@/routes/mexerica-specialists'
import { voiceConnections } from '@/routes/agent/voice-connections'
import { sendSpoken } from '@/routes/agent/voice-send'
import { persistedMessageToUiMessage } from '@/routes/mcp/transcript'
import { startMessageSearchBackfill, stopMessageSearchBackfill } from '@/mexerica/search/backfill'
import { startUnfinishedUploadSweep } from '@/mexerica/resumable-upload/sweep'
import { startPdfReading, stopPdfReading } from '@/mexerica/search/pdf-queue'
import { createMessageSearchRoutes } from '@/mexerica/search/routes'
import { startGmailReviewSweep } from '@/mexerica/gmail-review-live'
import { startGoogleRevocationSweep } from '@/mexerica/google-direct-revocations'
import { startPublicBotsSweep } from '@/mexerica/public-bots-sweep'
import { limitRequestBody } from '@/mexerica/request-body-limit'
import { createSkillAlertNoticeRoutes } from '@/mexerica/skill-alerts/routes'
import { createSkillPackNoticeRoutes } from '@/mexerica/skill-packs/notices'
import { configuredProvider } from '@/mexerica/personal-inbox/availability'
import { startSlackRecovery } from '@/mexerica/personal-inbox/slack/recovery'
import { startSlackDecisionReconcileSweep } from '@/mexerica/slack-decision-retry'
import { registerSlackDecisionCardHooks } from '@/mexerica/slack-decision-wiring'
import { startMexericaDataErasure } from '@/mexerica/team-data/erasure'
import { createTranscriptionLedgerRoutes } from '@/mexerica/transcription/ledger-routes'
import { installPauseEnded } from '@/mexerica/turn-pause/ended'
import { UPSTREAM_TELEGRAM_ENABLED } from '@/mexerica/upstream-telegram'
import { UPSTREAM_WHATSAPP_ENABLED } from '@/mexerica/upstream-whatsapp'
import { createVaultEntryRoutes } from '@/mexerica/vault-entries/routes'
import { createOutsideCheckRoutes } from '@/mexerica/outside-check/routes'
import { outsideCheckRouteDeps } from '@/mexerica/outside-check/wiring'
import { createImageRoutes } from '@/mexerica/images/routes'
import { createFalRelayRoutes } from '@/mexerica/images/relay-routes'
import { falRelayDeps, imageRouteDeps, startImageSweep } from '@/mexerica/images/wiring'
import { createReplySuggestionRoutes } from '@/mexerica/next-prompt/replies/routes'
import { createQuickQuestionRoutes } from '@/mexerica/quick-question/routes'
import { createResearchRoutes } from '@/mexerica/research/routes'
import { researchRouteDeps } from '@/mexerica/research/wiring'
import { createMexericaVoiceRoutes } from '@/mexerica/voice/routes'
import { createWhatsappRoutes, createWhatsappTurnRoutes } from '@/mexerica/whatsapp'
import { analyticsMiddleware } from '@/middleware/analytics'
import { requireAuth, requireTeamMember } from '@/middleware/auth'
import type { AuthVariables } from '@/middleware/auth'
import { responseCompression } from '@/middleware/compression'
import { jsonEtag } from '@/middleware/etag'
import { requestLog } from '@/middleware/request-log'
import { webClientAddress } from '@/mexerica/web-client-channel'
import { otelHono } from '@/otel'
import { adminRoutes } from '@/routes/admin'
import { requireAdmin } from '@/routes/admin/auth'
import * as agentRoutes from '@/routes/agent'
import { botImportRoutes } from '@/routes/agent/routes-bot-imports'
import { agentJournal } from '@/routes/agent-journal'
import { agentRemindersRoutes } from '@/routes/agent-reminders'
import { agentSessions } from '@/routes/agent-sessions'
import { agentTriggersRoutes } from '@/routes/agent-triggers'
import { asanaAppRoutes } from '@/routes/asana-app'
import { auth } from '@/routes/auth'
import { avatarsRoutes } from '@/routes/avatars'
import { canvaAppRoutes } from '@/routes/canva-app'
import { claudeCodeRuntimeSkills } from '@/routes/claude-code-runtime-skills'
import { cliRoutes } from '@/routes/cli'
import { cliAuthRoutes } from '@/routes/cli-auth'
import { cloudflareAppRoutes } from '@/routes/cloudflare-app'
import { desktopRoutes } from '@/routes/desktop'
import { discordRoutes } from '@/routes/discord'
import { discordAppRoutes } from '@/routes/discord-app'
import { downloadHandoffRateLimitRoutes } from '@/routes/download-handoff-rate-limit'
import { feedbackRoutes } from '@/routes/feedback'
import { figmaAppRoutes } from '@/routes/figma-app'
import { githubAppRoutes } from '@/routes/github-app'
import { gitlabAppRoutes } from '@/routes/gitlab-app'
import { health } from '@/routes/health'
import { invitationsRoutes } from '@/routes/invitations'
import { inviteLandingRoutes } from '@/routes/invite-landing'
import { conversationLandingRoutes } from '@/mexerica/routine-notices/landing'
import { jiraAppRoutes } from '@/routes/jira-app'
import { larkRoutes } from '@/routes/lark'
import { linearAppRoutes } from '@/routes/linear-app'
import { mcp } from '@/routes/mcp'
import { meetingsRoutes } from '@/routes/meetings'
import { createAreaPreferenceRoutes } from '@/routes/mexerica-areas'
import { createSilenceRoutes } from '@/routes/mexerica-silence'
import { oauthRoutes } from '@/routes/oauth'
import { personalCredentialRoutes } from '@/routes/personal-credentials'
import { plaudAppRoutes } from '@/routes/plaud-app'
import { posthogAppRoutes } from '@/routes/posthog-app'
import { pushRoutes } from '@/routes/push-devices'
import { sentryAppRoutes } from '@/routes/sentry-app'
import { slackRoutes } from '@/routes/slack'
import { slackAppRoutes } from '@/routes/slack-app'
import { supabaseAppRoutes } from '@/routes/supabase-app'
import { teamsRoutes } from '@/routes/teams'
import { telegramRoutes } from '@/routes/telegram'
import { trelloAppRoutes } from '@/routes/trello-app'
import { vaultRoutes } from '@/routes/vault'
import { vercelAppRoutes } from '@/routes/vercel-app'
import { webhooksRoutes } from '@/routes/webhooks'
import { internalWellKnownRoutes, wellKnownRoutes } from '@/routes/well-known'
import { whatsappRoutes } from '@/routes/whatsapp'

import type { AdminVars } from '@/routes/admin/auth'
import type { Context } from 'hono'

export { websocket } from '@/lib/websocket'

configureTurnRunner(agentRoutes)
registerSlackDecisionCardHooks()
installPauseEnded((task) => {
  noteBergaRunEnd(task, 'cancelled')
})

export const app = new Hono()

app.route(GROK_BRIDGE_PATH, createBotBridge(config.botBridge))
app.use(trimTrailingSlash())
// Outermost on purpose: compress() drops Content-Length, and otelHono reads
// that header in its finally block for http.response.body.size. Registered
// first, compression runs after otel has recorded the uncompressed size, so
// the metric keeps its meaning and only the wire shrinks.
app.use('*', responseCompression())
app.use('*', requestId())
// Before anything reads where a request came from: the address the web page's server signed.
app.use(
  '*',
  webClientAddress(() => config.web.ipKey),
)
// otelHono must come right after requestId() so it can stamp the request_id
// on the server span; and before any route handlers / cors so the span
// covers the whole pipeline.
app.use('*', otelHono())
app.use('*', requestLog())
app.use(
  '*',
  cors({
    origin: '*',
    allowHeaders: [
      'Authorization',
      'Content-Type',
      'X-Atlas-Locale',
      'X-Atlas-Url',
      'X-Atlas-Client',
      'X-Mexerica-Legal-Consent',
    ],
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  }),
)
// Capture every request as a PostHog `api_request` event. After cors so
// preflights are visible to the skip filter; reads userId/teamId post-next.
app.use('*', analyticsMiddleware)
// Innermost, so request logs, spans and analytics record the 304 that is sent;
// still inside compression, so the tag hashes the uncompressed body.
app.use('*', jsonEtag())
app.use('*', limitRequestBody)

app.get('/openapi.json', (c) => c.json(openApiDocument))
app.route('/health', health)
if (cloudSaleEnabled())
  app.route('/cloud-machines', createCloudAgentRoutes({ observedAddress: clientIp }))
if (config.mexericaCloudSale.mode === 'simulated')
  app.route('/cloud-sale-simulator', createCloudSaleSimulatorRoutes(cloudSaleWiring().simulator))
if (config.mexericaCloudSale.mode === 'test')
  app.route('/cloud-sale', createCloudSaleEventRoutes(cloudSaleRuntime().ports))
// Public OIDC issuer metadata for AWS BYOS web-identity federation. AWS STS
// fetches these unauthenticated, so they live outside the auth'd route tree.
app.route('/.well-known', wellKnownRoutes)
// The internal issuer's JWKS (conversation tokens), kept apart from the one above.
app.route('/internal/.well-known', internalWellKnownRoutes)
app.route('/auth', cliAuthRoutes)
app.route('/auth', auth)
app.route('/avatars', avatarsRoutes)
// Server-to-server abuse fence for nuphos.ai's public email handoff. The route
// authenticates its caller and fails closed when shared Redis is unavailable.
app.route('/internal/download-handoff-rate-limit', downloadHandoffRateLimitRoutes)
app.route('/internal/claude-code-runtime-skills', claudeCodeRuntimeSkills)
app.route('/cli', cliRoutes)
app.route('/desktop', desktopRoutes)
app.route('/composio-catalog', createComposioCatalogRoutes())
app.route('/composio-connections', composioConnectionRoutes.callback)
app.route('/official-mcp', officialMcpRoutes.callback)
app.route('/mexerica/google-calendar', googleCalendarRoutes.callback)
app.route('/mexerica/todoist', todoistRoutes.callback)
app.route('/mexerica/personal-inbox', personalInboxRoutes.callback)
app.route('/connection-policies', createConnectionPolicyRoutes())
app.route('/mexerica-ai', createMexericaAiRoutes())
app.route('/mexerica-chrome', createChromeExtensionRoutes())
app.route(
  '/mexerica/x-bot',
  createXBotRoutes({
    requireAuth: (c, next) => requireAuth(c, next),
    adminOf: async (c) => {
      const admin = c as unknown as Context<{ Variables: AdminVars }>
      let adminUserId: string | null = null

      try {
        await requireAdmin(admin, async () => {
          adminUserId = admin.get('adminUserId') ?? null
        })
      } catch {
        return null
      }

      return adminUserId
    },
    webAdminOf: webAdminCheck(),
    isAdmin: (userId) => isInstanceAdmin(userId),
  }),
)
app.route('/mexerica-voice', createMexericaVoiceRoutes())
app.route('/mexerica-research', createResearchRoutes(researchRouteDeps(), requireAuth))
app.route('/mexerica-outside-check', createOutsideCheckRoutes(outsideCheckRouteDeps(), requireAuth))
app.route('/mexerica-images', createImageRoutes(imageRouteDeps(), requireAuth))
app.route('/mexerica-fal', createFalRelayRoutes(falRelayDeps(), requireAuth))
app.route('/mexerica-storage', createBotStorageObjectRoutes())
app.route(GUEST_FOLDER_PATH, createGuestFolderPages())
app.route('/mexerica-pages', createPageOpenerRoutes())
app.route('/mexerica-private', createPrivateRoomRoutes())
app.route('/mexerica-reserved', createReservedBotRoutes())
app.route('/mexerica-specialists', createSpecialistRoutes())
app.route('/mexerica-areas', createAreaPreferenceRoutes())
app.route('/mexerica-reply-suggestions', createReplySuggestionRoutes(requireAuth))
app.route('/mexerica-chat-summary', createChatSummaryRoutes(requireAuth))
app.route('/mexerica-quick-question', createQuickQuestionRoutes(requireAuth))
app.route('/mexerica-silence', createSilenceRoutes())
app.route('/mexerica-initiative', createInitiativeRoutes(requireAuth))
app.route('/mexerica-vault', createVaultEntryRoutes())
app.route(OPENAI_ASYNC_PATH, createOpenAIAsyncRoutes(requireAuth))
app.route(
  '/mexerica-settings',
  createChatSettingsRoutes(async (path, init) => await app.request(path, init, APPROVED_CARD)),
)
setVoiceApp({
  dispatch: async (path, init) => await app.request(path, init),
  send: sendSpoken,
  connected: voiceConnections,
})
app.route('/mexerica-plugins', createPluginRoutes())
app.route(
  '/mexerica-mail',
  createMailRoutes<AuthVariables>({
    guards: [requireAuth, requireTeamMember()],
    person: requirePerson,
  }),
)
app.route('/mexerica-whatsapp', createWhatsappRoutes())
app.route('/mexerica-whatsapp-turn', createWhatsappTurnRoutes())
app.route('/mexerica-guest-turn', createPublicBotsGuestTurnRoutes())
app.route('/mexerica-transcription-ledger', createTranscriptionLedgerRoutes())
app.route('/mexerica-skill-alerts', createSkillAlertNoticeRoutes(requireAuth))
app.route('/mexerica-skill-packs', createSkillPackNoticeRoutes())
app.route('/mexerica-calendly-hooks', calendlyHookRoutes)
app.route('/mexerica-calendly', createCalendlyNoticeRoutes(requireAuth))
app.route(
  '/mexerica-mcp-calls',
  createMcpCallAuditRoutes({ authenticate: requireAuth, verifyTeamId: resolveVerifiedTeamId }),
)
const externalMcp = createExternalMcp(requireAuth)

app.route(RESOURCE_PATH, externalMcp.resource)
app.route(ISSUER_PATH, externalMcp.issuer)
app.route('/.well-known', externalMcp.discovery)
app.route('/mexerica-search', createMessageSearchRoutes({ verifyTeamId: resolveVerifiedTeamId }))
app.route('/feedback', feedbackRoutes)
app.route('/push', pushRoutes)
app.route('/teams', teamsRoutes)
app.route('/invitations', invitationsRoutes)
app.route('/agent/triggers', agentTriggersRoutes)
app.route('/agent/reminders', agentRemindersRoutes)
app.route('/agent', botImportRoutes)
app.route('/agent', agentRoutes.agent)

app.route('/agent-journal', agentJournal)
app.route('/webhooks', webhooksRoutes)
app.use('/agent-sessions/*', runtimeCallerScope)
app.route('/agent-sessions', agentSessions)
// MCP (Model Context Protocol) server — lets external MCP clients (Claude Code,
// Codex, …) talk to the Nuphos Agent. See routes/mcp.ts.
app.route('/mcp', mcp)
// OAuth 2.1 authorization server backing the MCP flow (DCR + PKCE authorize +
// token). Unauthenticated by design — this IS the auth surface. See routes/oauth.ts.
app.route('/oauth', oauthRoutes)
// Team-invitation email landing page (deep-links into the app, download
// fallback). Unauthenticated by design — reached from an email click.
app.route('/invite', inviteLandingRoutes)
app.route('/open', conversationLandingRoutes)
app.route('/github-app', githubAppRoutes)
app.route('/gitlab-app', gitlabAppRoutes)
app.route('/cloudflare-app', cloudflareAppRoutes)
app.route('/linear-app', linearAppRoutes)
app.route('/meetings', meetingsRoutes)
app.route('/personal-credentials', personalCredentialRoutes)
app.route('/vault', vaultRoutes)
app.route('/jira-app', jiraAppRoutes)
app.route('/asana-app', asanaAppRoutes)
app.route('/trello-app', trelloAppRoutes)
app.route('/figma-app', figmaAppRoutes)
app.route('/supabase-app', supabaseAppRoutes)
app.route('/vercel-app', vercelAppRoutes)
app.route('/canva-app', canvaAppRoutes)
app.route('/plaud-app', plaudAppRoutes)
app.route('/posthog-app', posthogAppRoutes)
app.route('/sentry-app', sentryAppRoutes)
app.route('/slack-app', slackAppRoutes)
app.route('/discord-app', discordAppRoutes)
app.route('/discord', discordRoutes)
app.route('/slack', slackRoutes)
app.route('/lark', larkRoutes)
if (UPSTREAM_TELEGRAM_ENABLED) app.route('/telegram', telegramRoutes)
if (UPSTREAM_WHATSAPP_ENABLED) app.route('/whatsapp', whatsappRoutes)
app.route('/admin', adminRoutes)

app.notFound(notFoundHandler)
app.onError(errorHandler)

let stopComputerWaitSweep: (() => void) | undefined
let stopBellSweep: (() => void) | undefined
let stopSlackDecisionReconcileSweep: (() => Promise<void>) | undefined
let stopIdleReplaySweep: (() => void) | undefined
let stopIdleBoxSweep: (() => void) | undefined
let stopPlanBoxSweep: (() => void) | undefined
let stopCloudWorkSweep: (() => void) | undefined
let stopImageSweep: (() => void) | undefined
let stopUnfinishedUploadSweep: (() => void) | undefined
let stopCompletionNoticeSweep: (() => Promise<void>) | undefined
let stopModelCatalogRefresh: (() => void) | undefined
let stopCloudSaleWorker: (() => Promise<void>) | undefined

export async function startMexericaJobs(): Promise<void> {
  await renameGuideBots()
  stopBellSweep = retryBridgeStartup(() => startBridgeSweeps(config.botBridge))
  void hearChromeStops()
  setupComputerWaitReceipts()
  stopComputerWaitSweep = startComputerWaitSweep()
  await startOwedWakesSweep()
  await startKeptDeliveriesSweep()
  stopSlackDecisionReconcileSweep = startSlackDecisionReconcileSweep()
  if (configuredProvider('slack')) startSlackRecovery()
  startMexericaDataErasure()
  startPluginWorker()
  startPublicBotsSweep()
  const { startRoutineNoticeSweep } = await import('@/mexerica/routine-notices/sweep')

  stopCompletionNoticeSweep ??= startRoutineNoticeSweep()
  startGmailReviewSweep()
  startGoogleRevocationSweep()
  startAutopilotScheduler()
  startCouncilWorker()
  startLoopSweeper()
  startFollowUpSweeper()
  startInitiativeSweeper()
  startWorkflowSweeper()
  startVaultOpeningSweep()
  startIssueSyncSweeper()
  startProjectDeletionSweeper(projectDataDeps)
  startProjectWikiJobs()
  startIdleCompactionSweeper(undefined, {
    loadPriorMessages: (intent) =>
      loadIdleCompactionPriorMessages(intent, persistedMessageToUiMessage),
  })
  stopIdleReplaySweep ??= startIdleReplaySweeper()
  startComposioCatalogRefresh()
  stopIdleBoxSweep = startIdleBoxSweep()
  stopPlanBoxSweep = startPlanBoxSweep()
  stopCloudWorkSweep = startCloudWorkSweep()
  stopModelCatalogRefresh = startModelCatalogRefresh()
  startMessageSearchBackfill()
  startPdfReading()
  startConversationFileMoveSweep()
  stopImageSweep ??= startImageSweep()
  stopUnfinishedUploadSweep ??= startUnfinishedUploadSweep()
  if (cloudSaleEnabled()) {
    const sale = cloudSaleRuntime()

    await sale.ensureIndexes()
    stopCloudSaleWorker ??= startCloudSaleWorker(sale.ports, sale)
  }
}

export async function stopMexericaJobs(): Promise<void> {
  stopComputerWaitSweep?.()
  stopOwedWakesSweep()
  stopKeptDeliveriesSweep()
  stopBellSweep?.()
  stopLoopSweeper()
  stopFollowUpSweeper()
  stopInitiativeSweeper()
  stopWorkflowSweeper()
  stopVaultOpeningSweep()
  stopIssueSyncSweeper()
  stopProjectDeletionSweeper()
  stopProjectWikiJobs()
  stopIdleCompactionSweeper()
  stopIdleReplaySweep?.()
  stopIdleReplaySweep = undefined
  stopIdleBoxSweep?.()
  stopPlanBoxSweep?.()
  stopCloudWorkSweep?.()
  stopImageSweep?.()
  stopImageSweep = undefined
  stopUnfinishedUploadSweep?.()
  stopUnfinishedUploadSweep = undefined
  stopModelCatalogRefresh?.()
  await stopCloudSaleWorker?.()
  stopCloudSaleWorker = undefined
  await Promise.allSettled([
    stopMessageSearchBackfill(),
    stopPdfReading(),
    stopSlackDecisionReconcileSweep?.(),
    stopAutopilotScheduler(),
    stopCompletionNoticeSweep?.(),
    stopCouncilWorker(),
  ])
}
