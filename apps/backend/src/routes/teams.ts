// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the origin's file plus the Mexerica changes */
import { Hono } from 'hono'
import { z } from 'zod'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { getAgentStats, isTimeZone } from '@/lib/agent/agent-stats'
import { boxUsageView } from '@/lib/agent/devices/box-instabox-limit'
import { listBoxUsageHistory } from '@/lib/agent/devices/box-usage-history'
import { entityRef, resolveEntityRefs } from '@/lib/agent/entity-refs'
import {
  ACTIVITY_RANGES,
  getTeamActivity,
  withOwnTitles,
  withoutHidden,
} from '@/lib/agent/team-activity'
import { usageNames } from '@/lib/agent/usage-names'
import { USAGE_BUCKETS, USAGE_DIMENSIONS, queryTeamUsage } from '@/lib/agent/usage-query'
import { getTeamUsageSeries } from '@/lib/agent/usage-summary'
import { QUOTA_HISTORY_RANGES } from '@/lib/claude-code-preview/runtime-quota-history'
import { zv } from '@/lib/validate'
import { createFallbackSettingsRoutes } from '@/mexerica/ai-fallback/routes'
import { createAutoCompactionRoutes } from '@/mexerica/auto-compaction/routes'
import { createResponseStyleRoutes } from '@/mexerica/response-style/routes'
import { createTeamNoticeRoutes } from '@/mexerica/team-notice/routes'
import { UPSTREAM_TELEGRAM_ENABLED } from '@/mexerica/upstream-telegram'
import { createBergaRoutes } from '@/mexerica/berga/routes'
import { createSpecialistRoutes } from '@/mexerica/berga/specialist/routes'
import { registerRoutineReconnect } from '@/mexerica/routine-reconnect/routes'
import { composioActionRoutes } from '@/mexerica/composio-action-routes'
import { composioConnectionRoutes } from '@/mexerica/composio-connection-routes'
import { officialMcpRoutes } from '@/mexerica/official-mcp/routes'
import { googleCalendarRoutes } from '@/mexerica/google-calendar/routes'
import { ottoRoutes } from '@/mexerica/otto/routes'
import { boxAccountRoutes } from '@/mexerica/box-accounts/routes'
import { calendlyRoutes } from '@/mexerica/calendly/routes'
import { todoistRoutes } from '@/mexerica/todoist/routes'
import { personalInboxRoutes } from '@/mexerica/personal-inbox/routes'
import { linearRoutes } from '@/mexerica/linear/routes'
import {
  mcpConnectionNameRoutes,
  teamConnectionNameRoutes,
} from '@/mexerica/connection-name-routes'
import { teamDefaultModelRoutes } from '@/mexerica/default-model/routes'
import { createModelCatalogRoutes } from '@/mexerica/model-catalog/routes'
import { createMcpConnectionIconRoutes } from '@/mexerica/mcp-connection-icon-routes'
import { createMexericaHomeRoutes } from '@/mexerica/home/routes'
import { createPersonalTasksRoutes } from '@/mexerica/personal-tasks/routes'
import { createAgentExchangeRoutes } from '@/mexerica/agent-exchanges/routes'
import { createPersonalNotesRoutes } from '@/mexerica/personal-notes/routes'
import { createPersonalPeopleRoutes } from '@/mexerica/personal-people/routes'
import { createDeliverableRoutes } from '@/mexerica/projects/deliverables/routes'
import { createProjectRoutes } from '@/mexerica/projects/routes'
import { createGuestFolderOwnerRoutes } from '@/mexerica/guest-folders/owner-routes'
import { createSavedAnswerRoutes } from '@/mexerica/saved-answers/routes'
import { createSkillAlertRoutes } from '@/mexerica/skill-alerts/routes'
import { createSkillCheckupRoutes } from '@/mexerica/skill-checkup/routes'
import { createSkillTrialRoutes } from '@/mexerica/skill-trial/routes'
import { createSkillLinkRoutes } from '@/mexerica/skill-links/routes'
import { createSkillPackRoutes } from '@/mexerica/skill-packs/routes'
import { usageImageFor } from '@/mexerica/usage-image/offered'
import { createChatPreviewRoutes } from '@/mexerica/chat-ui/previews-routes'
import { createSkillApprovalRoutes } from '@/mexerica/skill-approval/routes'
import { createSkillsDiscoverRoutes } from '@/mexerica/skills-discover/routes'
import { createTaskPlanRoutes } from '@/mexerica/task-plan/routes'
import { githubAccountRulesRoutes } from '@/mexerica/github-account-rules/routes'
import { createSharedTaskRoutes } from '@/mexerica/shared-tasks/routes'
import { createUsageSpikeRoutes } from '@/mexerica/usage-spike/routes'
import { createCloudCustomerRoutes } from '@/mexerica/cloud-customer/routes'
import { createCloudSaleSimulatorTeamRoutes } from '@/mexerica/cloud-sale-simulator/routes'
import { createCloudWorkRoutes } from '@/mexerica/cloud-work/routes'
import { cloudSaleEnabled, cloudSaleRuntime } from '@/mexerica/cloud-sale/runtime'
import { registerSkybergaRoutes } from '@/mexerica/skyberga/wiring'
import { requireAuth, requireTeamMember, requireTeamRole } from '@/middleware/auth'
import { agentRemindersRoutes } from '@/routes/agent-reminders'
import { agentTriggersRoutes } from '@/routes/agent-triggers'
import { aliyunAccountsRoutes } from '@/routes/aliyun-accounts'
import { architectureDiagramsRoutes } from '@/routes/architecture-diagrams'
import { asanaAccountsRoutes } from '@/routes/asana-accounts'
import { awsAccountsRoutes } from '@/routes/aws-accounts'
import { azureAccountsRoutes } from '@/routes/azure-accounts'
import { betterStackIntegrationsRoutes } from '@/routes/betterstack-integrations'
import { boardFoldersRoutes } from '@/routes/board-folders'
import { boardsRoutes } from '@/routes/boards'
import { cloudflareAccountsRoutes } from '@/routes/cloudflare-accounts'
import { teamClusters } from '@/routes/clusters'
import { connectorOAuthRoutes } from '@/routes/connector-oauth'
import { nuphosDashboardsRoutes } from '@/routes/dashboards'
import { databaseConnectionsRoutes } from '@/routes/database-connections'
import { designsRoutes } from '@/routes/designs'
import { discordAgentRoutes } from '@/routes/discord-agent'
import { discordInstallationsRoutes } from '@/routes/discord-installations'
import { fileTransfersRoutes } from '@/routes/file-transfers'
import { gcpProjectsRoutes } from '@/routes/gcp-projects'
import { githubInstallationsRoutes } from '@/routes/github-installations'
import { gitlabBindingsRoutes } from '@/routes/gitlab-bindings'
import { googleOAuthClientRoutes } from '@/routes/google-oauth-client'
import { grafanaInstancesRoutes } from '@/routes/grafana-instances'
import { hetznerAccountsRoutes } from '@/routes/hetzner-accounts'
import { homeLayoutRoutes } from '@/routes/home-layout'
import { huaweiAccountsRoutes } from '@/routes/huawei-accounts'
import { instaboxAccountsRoutes } from '@/routes/instabox-accounts'
import { meetingRecallAccountRoutes } from '@/routes/meeting-recall-account'
import { toolCreditsRoutes } from '@/routes/tool-credits'
import { instructionsRoutes } from '@/routes/instructions'
import { jiraSitesRoutes } from '@/routes/jira-sites'
import { knowledgeRoutes } from '@/routes/knowledge'
import { larkInstallationsRoutes } from '@/routes/lark-installations'
import { telegramInstallationsRoutes } from '@/routes/telegram-installations'
import { linearWorkspacesRoutes } from '@/routes/linear-workspaces'
import { linodeAccountsRoutes } from '@/routes/linode-accounts'
import { monitoringRoutes } from '@/routes/monitoring'
import { onpremClustersRoutes } from '@/routes/onprem-clusters'
import { permissionGrantProposalsRoutes } from '@/routes/permission-grant-proposals'
import {
  composioRoutes,
  personalCredentialTokenRoutes,
} from '@/routes/personal-credential-handouts'
import { plaudAccountsRoutes } from '@/routes/plaud-accounts'
import { posthogIntegrationsRoutes } from '@/routes/posthog-integrations'
import { runtimeFallbackRoutes } from '@/routes/runtime-fallback'
import { secureframeIntegrationsRoutes } from '@/routes/secureframe-integrations'
import { sentryAccountsRoutes } from '@/routes/sentry-accounts'
import { sidebarFavoritesRoutes } from '@/routes/sidebar-favorites'
import { teamSlackMappings } from '@/routes/slack/mappings'
import { slackInstallationsRoutes } from '@/routes/slack-installations'
import { sonarqubeIntegrationsRoutes } from '@/routes/sonarqube-integrations'
import { tailscaleClientsRoutes } from '@/routes/tailscale-clients'
import { teamConnectorsRoutes } from '@/routes/team-connectors'
import { registerTeamRemoteEndpointRoutes } from '@/routes/team-remote-endpoints'
import { teamSkillsRoutes } from '@/routes/team-skills'
import { registerAgentRuntimeRoutes } from '@/routes/teams/agent-runtimes'
import {
  dispatchConversationTeamApi,
  requireUserOrConversationAuth,
} from '@/routes/teams/conversation-auth'
import { registerTeamComputerRoutes } from '@/routes/teams/computers'
import { registerTeamInvitationRoutes } from '@/routes/teams/invitations'
import { registerBindingShareRoutes } from '@/routes/teams/binding-share'
import { registerTeamManagementRoutes } from '@/routes/teams/management'
import { registerTeamImportRoutes } from '@/routes/teams/migration-import'
import { registerTeamMigrationRoutes } from '@/routes/teams/migration'
import { registerTeamsRootRoutes } from '@/routes/teams/root'
import { registerTokenConnectorRoutes } from '@/routes/teams/token-connector-routes'
import { tencentAccountsRoutes } from '@/routes/tencent-accounts'
import { trelloIntegrationsRoutes } from '@/routes/trello-integrations'
import { uptimeKumaInstancesRoutes } from '@/routes/uptime-kuma-instances'
import { vantaIntegrationsRoutes } from '@/routes/vanta-integrations'
import { voiceTranscriptionsRoutes } from '@/routes/voice-transcriptions'
import { volcengineAccountsRoutes } from '@/routes/volcengine-accounts'
import { zeaburProvidersRoutes } from '@/routes/zeabur-providers'

import { teamAgentChanges } from './teams/agent-changes'
import { registerRuntimeLoginRoutes } from './teams/runtime-login'
import { registerSignInRequestRoutes } from './teams/sign-in-requests'

import type { UsageDimension } from '@/lib/agent/usage-query'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { ConversationTeamAuthVariables } from '@/routes/teams/conversation-auth'

export const teamsRoutes = new Hono<{ Variables: ConversationTeamAuthVariables }>()
teamsRoutes.use('/:teamId/mexerica-guest-folders/*', async (c, next) => {
  if (!config.mexericaGuestFolders) {
    c.header('Cache-Control', 'private, no-store')
    throw new AppError(404, 'not_found', 'Not found')
  }
  await next()
})
teamsRoutes.use('*', requireUserOrConversationAuth)

registerTeamsRootRoutes(teamsRoutes)
registerTeamImportRoutes(teamsRoutes)

const activityQuerySchema = z.object({
  range: z.enum(Object.keys(ACTIVITY_RANGES) as [keyof typeof ACTIVITY_RANGES]).default('7d'),
})

const statsQuerySchema = activityQuerySchema.extend({
  scope: z.enum(['me', 'team']).default('me'),
  // Days and hours are the viewer's own, so a streak ends at their midnight.
  timeZone: z.string().max(64).refine(isTimeZone, 'Unknown time zone').default('UTC'),
})

// `a,b` lists: the dimensions to group by, and each dimension's allowed values.
const csv = z
  .string()
  .max(4000)
  .transform((value) => value.split(',').filter(Boolean))
const usageQuerySchema = z
  .object({
    from: z.coerce.date(),
    to: z.coerce.date(),
    bucket: z.enum(USAGE_BUCKETS).optional(),
    timeZone: z.string().max(64).refine(isTimeZone, 'Unknown time zone').optional(),
    groupBy: csv.pipe(z.array(z.enum(USAGE_DIMENSIONS)).max(3)).default([]),
    ...Object.fromEntries(USAGE_DIMENSIONS.map((dimension) => [dimension, csv.optional()])),
  })
  .refine(({ from, to }) => from < to && to.getTime() - from.getTime() <= 400 * 86_400_000, {
    message: 'The range must run forward and span at most 400 days',
  })

const teamScoped = new Hono<{
  Variables: TeamAuthVariables & ConversationTeamAuthVariables
}>()

teamScoped.use('*', requireTeamMember())
teamScoped.use('*', dispatchConversationTeamApi)

if (cloudSaleEnabled())
  teamScoped.route(
    '/mexerica-cloud',
    createCloudCustomerRoutes(cloudSaleRuntime().customerReadSettings, {
      requireAuth,
      requireTeamMember: requireTeamMember(),
      requireAdministrator: requireTeamRole('ADMINISTRATOR'),
    }),
  )
if (config.mexericaCloudSale.mode === 'simulated')
  teamScoped.route(
    '/mexerica-cloud-simulator',
    createCloudSaleSimulatorTeamRoutes(requireTeamRole('ADMINISTRATOR')),
  )

registerSkybergaRoutes(teamScoped)
registerTeamManagementRoutes(teamScoped)
registerTeamMigrationRoutes(teamScoped)
registerBindingShareRoutes(teamScoped)
registerTeamInvitationRoutes(teamScoped)
registerTeamComputerRoutes(teamScoped)
registerAgentRuntimeRoutes(teamScoped)
registerRuntimeLoginRoutes(teamScoped)
registerSignInRequestRoutes(teamScoped)

teamScoped.get('/usage', async (c) =>
  c.json(
    await getTeamUsageSeries(c.get('teamId'), {
      userId: c.get('userId'),
      teamRole: c.get('teamRole'),
    }),
  ),
)
teamScoped.get('/agent-changes', teamAgentChanges)
// Every member sees the whole team's activity and stats; only an administrator
// sees the titles of other members' sessions.
teamScoped.get('/agent-activity', zv('query', activityQuerySchema), async (c) => {
  const activity = withoutHidden(await getTeamActivity(c.get('teamId'), c.req.valid('query').range))

  return c.json(
    c.get('teamRole') === 'ADMINISTRATOR' ? activity : withOwnTitles(activity, c.get('userId')),
  )
})
teamScoped.get('/agent-stats', zv('query', statsQuerySchema), async (c) =>
  c.json(
    await getAgentStats(c.get('teamId'), { viewerId: c.get('userId'), ...c.req.valid('query') }),
  ),
)
// The team's token usage, grouped and filtered by any dimension; names follow the viewer's role.
teamScoped.get('/usage/query', zv('query', usageQuerySchema), async (c) => {
  const { from, to, bucket, timeZone, groupBy, ...rest } = c.req.valid('query')
  // The schema spreads the dimension lists in, so their keys are lost to the type.
  const lists: Partial<Record<UsageDimension, string[]>> = rest
  const filters = Object.fromEntries(
    USAGE_DIMENSIONS.flatMap((dimension) => {
      const values = lists[dimension]

      return values?.length ? [[dimension, values]] : []
    }),
  )

  const viewer = { userId: c.get('userId'), teamRole: c.get('teamRole') }
  const query = { from, to, bucket, timeZone, groupBy, filters, viewerId: viewer.userId }
  const rows = await queryTeamUsage(c.get('teamId'), query)

  return c.json({
    rows,
    names: await usageNames(c.get('teamId'), viewer, groupBy, rows),
    ...(usageImageFor(c.get('teamId')) && { usageImage: true }),
  })
})
// Read-only compatibility for saved dashboard scripts and older desktop clients.
teamScoped.get('/billing/usage', async (c) =>
  c.json(
    await getTeamUsageSeries(c.get('teamId'), {
      userId: c.get('userId'),
      teamRole: c.get('teamRole'),
    }),
  ),
)
// The team's Box vCPU limit and use, for the Boxes section.
teamScoped.get('/box-usage', async (c) => c.json(await boxUsageView(c.get('teamId'))))
teamScoped.get(
  '/box-usage/history',
  zv(
    'query',
    z.object({
      range: z
        .enum(Object.keys(QUOTA_HISTORY_RANGES) as [keyof typeof QUOTA_HISTORY_RANGES])
        .default('1d'),
    }),
  ),
  async (c) => c.json(await listBoxUsageHistory(c.get('teamId'), c.req.valid('query').range)),
)
// What the objects a message points to are now, for the viewer (#6602).
teamScoped.post(
  '/entity-refs/resolve',
  zv('json', z.object({ refs: z.array(entityRef).max(50) }).strict()),
  async (c) =>
    c.json({
      refs: await resolveEntityRefs(c.req.valid('json').refs, {
        userId: c.get('userId'),
        teamId: c.get('teamId'),
      }),
    }),
)
teamScoped.route('/favorites', sidebarFavoritesRoutes)
teamScoped.route('/home-layout', homeLayoutRoutes)
teamScoped.route('/runtime-fallbacks', runtimeFallbackRoutes)
teamScoped.route('/auto-compaction', createAutoCompactionRoutes(requireTeamRole('ADMINISTRATOR')))
teamScoped.route(
  '/equivalent-models',
  createFallbackSettingsRoutes(requireTeamRole('ADMINISTRATOR')),
)
teamScoped.route('/usage-spike', createUsageSpikeRoutes())
teamScoped.route('/default-model', teamDefaultModelRoutes)
teamScoped.route('/model-catalog', createModelCatalogRoutes())
teamScoped.route('/instructions', instructionsRoutes)
teamScoped.route(
  '/response-style',
  createResponseStyleRoutes(requireTeamRole('ADMINISTRATOR', 'EDITOR')),
)
teamScoped.route('/notice', createTeamNoticeRoutes(requireTeamRole('ADMINISTRATOR')))
teamScoped.route('/voice-transcriptions', voiceTranscriptionsRoutes)

teamScoped.route('/clusters', teamClusters)
teamScoped.route('/aws-accounts', awsAccountsRoutes)
teamScoped.route('/permission-grant-proposals', permissionGrantProposalsRoutes)
teamScoped.route('/gcp-projects', gcpProjectsRoutes)
teamScoped.route('/tencent-accounts', tencentAccountsRoutes)
teamScoped.route('/aliyun-accounts', aliyunAccountsRoutes)
teamScoped.route('/volcengine-accounts', volcengineAccountsRoutes)
teamScoped.route('/azure-accounts', azureAccountsRoutes)
teamScoped.route('/huawei-accounts', huaweiAccountsRoutes)
teamScoped.route('/grafana-instances', grafanaInstancesRoutes)
registerTeamRemoteEndpointRoutes(teamScoped)
teamScoped.route('/architecture-diagrams', architectureDiagramsRoutes)
teamScoped.route('/designs', designsRoutes)
teamScoped.route('/board-folders', boardFoldersRoutes)
teamScoped.route('/boards', boardsRoutes)
teamScoped.route('/dashboards', nuphosDashboardsRoutes)
// Alias for desktop builds that predate the Dashboards rename.
teamScoped.route('/cost-dashboards', nuphosDashboardsRoutes)
teamScoped.route('/agent-triggers', agentTriggersRoutes)
teamScoped.route('/agent-reminders', agentRemindersRoutes)
teamScoped.route('/knowledge', knowledgeRoutes)
teamScoped.route('/github-installations', githubInstallationsRoutes)
teamScoped.route('/gitlab-bindings', gitlabBindingsRoutes)
teamScoped.route('/cloudflare-accounts', cloudflareAccountsRoutes)
teamScoped.route('/linode-accounts', linodeAccountsRoutes)
teamScoped.route('/onprem-clusters', onpremClustersRoutes)
teamScoped.route('/hetzner-accounts', hetznerAccountsRoutes)
teamScoped.route('/betterstack-integrations', betterStackIntegrationsRoutes)
teamScoped.route('/uptime-kuma-instances', uptimeKumaInstancesRoutes)
teamScoped.route('/linear-workspaces', linearWorkspacesRoutes)
teamScoped.route('/jira-sites', jiraSitesRoutes)
teamScoped.route('/asana-accounts', asanaAccountsRoutes)
teamScoped.route('/sentry-accounts', sentryAccountsRoutes)
teamScoped.route('/slack-installations', slackInstallationsRoutes)
teamScoped.route('/slack', teamSlackMappings)
teamScoped.route('/discord-installations', discordInstallationsRoutes)
teamScoped.route('/discord', discordAgentRoutes)
teamScoped.route('/lark-installations', larkInstallationsRoutes)
if (UPSTREAM_TELEGRAM_ENABLED) teamScoped.route('/telegram', telegramInstallationsRoutes)
teamScoped.route('/tailscale-clients', tailscaleClientsRoutes)
teamScoped.route('/zeabur-providers', zeaburProvidersRoutes)
teamScoped.route('/vanta-integrations', vantaIntegrationsRoutes)
teamScoped.route('/secureframe-integrations', secureframeIntegrationsRoutes)
teamScoped.route('/sonarqube-integrations', sonarqubeIntegrationsRoutes)
registerTokenConnectorRoutes(teamScoped)
teamScoped.route('/trello-integrations', trelloIntegrationsRoutes)
teamScoped.route('/instabox-accounts', instaboxAccountsRoutes)
teamScoped.route('/box-accounts', boxAccountRoutes)
teamScoped.route('/meetings/recall-account', meetingRecallAccountRoutes)
teamScoped.route('/tool-credits', toolCreditsRoutes)
teamScoped.route('/posthog-integrations', posthogIntegrationsRoutes)
teamScoped.route('/plaud-accounts', plaudAccountsRoutes)
teamScoped.route('/personal-credentials', personalCredentialTokenRoutes)
teamScoped.route('/composio', composioRoutes)
teamScoped.route('/google-oauth-client', googleOAuthClientRoutes)
teamScoped.route('/connectors', teamConnectorsRoutes)
teamScoped.route('/connection-names', teamConnectionNameRoutes)
teamScoped.route('/mexerica/github-account-rules', githubAccountRulesRoutes)
teamScoped.route('/mcp-connection-names', mcpConnectionNameRoutes)
teamScoped.route(
  '/mcp-connection-icons',
  createMcpConnectionIconRoutes(requireTeamRole('ADMINISTRATOR')),
)
teamScoped.route('/composio-connections', composioConnectionRoutes.team)
teamScoped.route('/official-mcp', officialMcpRoutes.team)
teamScoped.route('/google-calendar', googleCalendarRoutes.team)
teamScoped.route('/otto', ottoRoutes)
teamScoped.route('/calendly', calendlyRoutes.team)
teamScoped.route('/todoist', todoistRoutes.team)
teamScoped.route('/personal-inbox', personalInboxRoutes.team)
teamScoped.route('/linear', linearRoutes.team)
teamScoped.route('/composio-catalog-actions', composioActionRoutes)
teamScoped.route('/connector-oauth', connectorOAuthRoutes)
teamScoped.route('/monitoring', monitoringRoutes)
teamScoped.route('/file-transfers', fileTransfersRoutes)
teamScoped.route('/skills', teamSkillsRoutes)
teamScoped.route('/berga/specialist', createSpecialistRoutes())
teamScoped.route('/berga', registerRoutineReconnect(createBergaRoutes()))
teamScoped.route('/mexerica-skill-packs', createSkillPackRoutes())
teamScoped.route('/mexerica-skill-alerts', createSkillAlertRoutes())
teamScoped.route('/mexerica-skill-checkup', createSkillCheckupRoutes())
teamScoped.route('/mexerica-skill-trial', createSkillTrialRoutes())
teamScoped.route('/mexerica-skill-links', createSkillLinkRoutes())
teamScoped.route('/mexerica-skills-discover', createSkillsDiscoverRoutes())
teamScoped.route('/mexerica-skill-approval', createSkillApprovalRoutes())
teamScoped.route(
  '/mexerica-chat-previews',
  createChatPreviewRoutes(requireTeamRole('ADMINISTRATOR')),
)
teamScoped.route('/mexerica-home', createMexericaHomeRoutes())
teamScoped.route('/personal-tasks/v1', createPersonalTasksRoutes())
teamScoped.route('/personal-people/v1', createPersonalPeopleRoutes())
teamScoped.route('/agent-exchanges', createAgentExchangeRoutes())
teamScoped.route('/personal-notes/v1', createPersonalNotesRoutes())
teamScoped.route('/mexerica-projects', createProjectRoutes())
teamScoped.route('/mexerica-cloud-work', createCloudWorkRoutes())
teamScoped.route('/mexerica-saved-answers', createSavedAnswerRoutes())
teamScoped.route(
  '/mexerica-guest-folders',
  createGuestFolderOwnerRoutes(requireTeamRole('ADMINISTRATOR', 'EDITOR')),
)
teamScoped.route('/mexerica-project-deliverables', createDeliverableRoutes())
teamScoped.route('/mexerica-task-plans', createTaskPlanRoutes())
teamScoped.route('/mexerica-shared-tasks', createSharedTaskRoutes())
teamScoped.route('/database-connections', databaseConnectionsRoutes)
teamsRoutes.route('/:teamId', teamScoped)
