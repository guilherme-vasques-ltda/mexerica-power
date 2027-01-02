// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { accountScoped } from '../../app/accountStorage.ts'

/** Every query key starts with its scope, so one `invalidateQueries` on a prefix refreshes all
 *  of it. Build keys here, never inline. */
export const queryKeys = {
  topicResults: (
    teamId: string,
    userId: string,
    channelId: string,
    bot: string,
    messageIds: readonly string[],
  ) => [...queryKeys.team(teamId), 'topic-results', userId, channelId, bot, messageIds] as const,
  /** The public Bot template catalog: the same for every team. */
  engineEnabled: (userId: string | undefined) => ['user', userId, 'engine-enabled'] as const,
  engineOffer: (userId: string | undefined) => ['user', userId, 'engine-offer'] as const,
  pageOutcomes: (userId: string) => ['user', userId, 'page-outcomes'] as const,
  botTemplates: () => ['bot-templates'] as const,
  /** The newest Claude Code and Codex conversations on this computer. */
  localSessions: (limit: number) => ['local-sessions', limit] as const,
  pages: (userId: string | undefined) => ['user', userId, 'mexerica-pages'] as const,
  team: (teamId: string) => ['team', teamId] as const,
  boxUnsent: (teamId: string, deviceId: string) =>
    [...queryKeys.team(teamId), accountScoped('box-unsent'), deviceId] as const,
  savedAnswers: (teamId: string, userId: string) =>
    [...queryKeys.team(teamId), 'saved-answers', userId] as const,
  savedAnswersOffered: (teamId: string, userId: string) =>
    [...queryKeys.savedAnswers(teamId, userId), 'offered'] as const,
  savedAnswerList: (teamId: string, userId: string) =>
    [...queryKeys.savedAnswers(teamId, userId), 'list'] as const,
  savedAnswerQuestion: (teamId: string, userId: string, requestId: string, answer: string) =>
    [...queryKeys.savedAnswers(teamId, userId), 'question', requestId, answer] as const,
  /** What this window just kept for a question, so a redrawn card still says so. */
  savedAnswerKept: (teamId: string, userId: string, requestId: string) =>
    ['saved-answer-kept', teamId, userId, requestId] as const,
  guestFolders: (teamId: string) =>
    [...queryKeys.team(teamId), accountScoped('guest-folders')] as const,
  guestFolder: (teamId: string, sessionId: string) =>
    [...queryKeys.guestFolders(teamId), sessionId] as const,
  agentExchanges: (teamId: string) =>
    [...queryKeys.team(teamId), accountScoped('agent-exchanges')] as const,
  agentExchange: (teamId: string, sessionId: string, peerId: string) =>
    [...queryKeys.agentExchanges(teamId), sessionId, peerId] as const,
  approvalDetails: (teamId: string, sessionId: string, waitId: string | undefined) =>
    [...queryKeys.team(teamId), accountScoped('approval-details'), sessionId, waitId] as const,
  voiceRequests: (teamId: string | undefined, userId: string, sessionId: string) =>
    [...queryKeys.team(teamId ?? ''), 'voice-requests', userId, sessionId] as const,
  bergaCorrection: (teamId: string, userId: string, sessionId: string) =>
    [...queryKeys.team(teamId), 'berga-correction', userId, sessionId] as const,
  teamResources: (teamId: string) =>
    [...queryKeys.team(teamId), accountScoped('resources')] as const,
  teamConnectors: (teamId: string) => [...queryKeys.teamResources(teamId), 'connectors'] as const,
  githubPull: (teamId: string, installationId: number, repo: string, pullNumber: number) =>
    [
      ...queryKeys.team(teamId),
      accountScoped('github-pull'),
      installationId,
      repo,
      pullNumber,
    ] as const,
  gitlabNamespaces: (teamId: string) =>
    [...queryKeys.teamResources(teamId), 'gitlab-namespaces'] as const,
  databaseConnections: (teamId: string) =>
    [...queryKeys.teamResources(teamId), 'databases'] as const,
  teamDefaultModel: (teamId: string, userId: string, epoch: number, visit: string) =>
    [...queryKeys.team(teamId), 'default-model', userId, epoch, visit] as const,
  defaultModelCatalog: (setting: readonly unknown[], revision: number, runtimeId: string) =>
    [...setting, 'catalog', revision, runtimeId] as const,
  /** The server's public model catalog: what is new, retired and its successor. */
  modelCatalog: (teamId: string) => [...queryKeys.team(teamId), 'model-catalog'] as const,
  /** Without a model, the prefix of every read of the person's view of the setting. */
  autoCompaction: (teamId: string, userId: string, model?: string) =>
    [...queryKeys.team(teamId), 'auto-compaction', userId, ...(model ? [model] : [])] as const,
  /** Channels open to the team that the viewer is not in. */
  openChannels: (teamId: string, search: string) =>
    [...queryKeys.team(teamId), 'open-channels', search] as const,
  /** Whether the server can summarize a conversation. */
  chatSummaryAvailable: (userId: string | undefined) =>
    ['user', userId, 'chat-summary-available'] as const,
  excerptQuestionAvailable: (userId: string | undefined) =>
    ['user', userId, 'excerpt-question-available'] as const,
  quickQuestionOffer: (teamId: string, userId: string) =>
    [...queryKeys.team(teamId), 'quick-question', userId] as const,
  quickQuestionBots: (teamId: string, userId: string) =>
    [...queryKeys.team(teamId), 'quick-question-bots', userId] as const,
  replySwitch: (teamId: string, userId: string) =>
    [...queryKeys.team(teamId), 'reply-switch', userId] as const,
  replySuggestions: (
    teamId: string,
    userId: string,
    channelId: string,
    messageId: string,
    revision?: string,
  ) =>
    [
      ...queryKeys.team(teamId),
      'reply-suggestions',
      userId,
      channelId,
      messageId,
      revision,
    ] as const,
  usageSpike: (teamId: string, userId: string | undefined) =>
    [...queryKeys.team(teamId), 'usage-spike', userId] as const,
  answerSuggestion: (teamId: string, sessionId: string, requestId: string, updatedAt?: string) =>
    [...queryKeys.team(teamId), 'answer-suggestion', sessionId, requestId, updatedAt] as const,
  triggers: (teamId: string) => [...queryKeys.team(teamId), 'triggers'] as const,
  triggerList: (teamId: string, ...scope: string[]) =>
    [...queryKeys.triggers(teamId), 'list', ...scope] as const,
  trigger: (teamId: string, triggerId: string) =>
    [...queryKeys.triggers(teamId), 'detail', triggerId] as const,
  triggerItems: (teamId: string, triggerId: string, userId: string) =>
    [...queryKeys.triggers(teamId), 'items', triggerId, userId] as const,
  triggerQuote: (
    teamId: string,
    triggerId: string,
    userId: string,
    itemId: string,
    versionId: string,
  ) => [...queryKeys.triggerItems(teamId, triggerId, userId), 'quote', itemId, versionId] as const,
  visualDesigns: (teamId: string) => [...queryKeys.team(teamId), 'designs'] as const,
  visualDesign: (teamId: string, id: string) => [...queryKeys.visualDesigns(teamId), id] as const,
  visualMap: (teamId: string, id: string) =>
    [...queryKeys.architectureDiagrams(teamId), id] as const,
  architectureDiagrams: (teamId: string) =>
    [...queryKeys.team(teamId), 'architecture-diagrams'] as const,
  driveChoices: (teamId: string, userId: string) =>
    [...queryKeys.team(teamId), 'drive', userId, 'choices'] as const,
  drivePublicLinks: (teamId: string, userId: string) =>
    [...queryKeys.team(teamId), 'drive', userId, 'public-links'] as const,
  driveLinkInventory: (teamId: string, userId: string, target: string) =>
    [...queryKeys.drivePublicLinks(teamId, userId), 'inventory', target] as const,
  driveSourceWatches: (teamId: string, userId: string) =>
    [...queryKeys.team(teamId), 'drive', userId, 'source-watches'] as const,
  driveWatchDocuments: (teamId: string, userId: string) =>
    [...queryKeys.team(teamId), 'drive', userId, 'source-watch-documents'] as const,
  wikiSearch: (teamId: string, userId: string, query: string) =>
    [...queryKeys.team(teamId), 'drive', userId, 'list', true, query] as const,
  wikiSnapshot: (teamId: string, userId: string, id: string) =>
    [...queryKeys.team(teamId), 'drive', userId, 'document', true, id] as const,
  initialWorkRequest: (teamId: string, userId: string, sessionId: string) =>
    [...queryKeys.team(teamId), 'initial-work-request', userId, sessionId] as const,
  workAlbum: (teamId: string, userId: string, sessionId: string) =>
    [...queryKeys.team(teamId), 'work-album', userId, sessionId] as const,
  svgFile: (teamId: string, groupId: string, fileId: string) =>
    [...queryKeys.team(teamId), 'svg-file', groupId, fileId] as const,
  workImage: (
    teamId: string,
    sessionId: string,
    groupId: string,
    fileId: string,
    preview?: 'thumbnail' | 'option',
  ) => [...queryKeys.team(teamId), 'work-image', sessionId, groupId, fileId, preview] as const,
  pageProposals: (teamId: string, ...scope: readonly (string | number)[]) =>
    [...queryKeys.team(teamId), 'page-proposals', ...scope] as const,
  teamGoogleClient: (teamId: string) => ['team', teamId, 'google-oauth-client'] as const,
  /** The people and Bots a chat can bring in. Under the team, so a Bot made public refreshes it. */
  teamDirectory: (teamId: string) => [...queryKeys.team(teamId), 'directory'] as const,
  /** The chats teammates brought one of the viewer's Bots into without them. */
  botGuestChats: (teamId: string, botId: string) =>
    [...queryKeys.team(teamId), 'bot-guest-chats', botId] as const,
  /** Under `botGuestChats`, so refreshing the list refreshes what was read from its chats. */
  botGuestChat: (teamId: string, botId: string, chatId: string) =>
    [...queryKeys.botGuestChats(teamId, botId), chatId] as const,
  teamMembers: (teamId: string) => [...queryKeys.team(teamId), 'members'] as const,
  /** Under `teamMembers`, so refreshing the members refreshes this too. */
  teamMembersWithRemoved: (teamId: string) =>
    [...queryKeys.teamMembers(teamId), 'with-removed'] as const,
  /** The Chats the sidebar lists: the viewer's agents and the channels they joined. */
  agentSessions: (teamId: string) => [...queryKeys.team(teamId), 'agent-sessions'] as const,
  archivedChats: (teamId: string, userId: string) =>
    [...queryKeys.team(teamId), 'archived-chats', userId] as const,
  archivedChatsAccess: (teamId: string, userId: string) =>
    [...queryKeys.team(teamId), 'archived-chats-access', userId] as const,
  /** The images saved on this computer for one conversation. */
  chatImages: (teamId: string, sessionId: string) =>
    [...queryKeys.team(teamId), 'chat-images', sessionId] as const,
  catalogApproval: (teamId: string, sessionId: string) =>
    [...queryKeys.team(teamId), 'mcp-catalog-approval', sessionId] as const,
  mcpElicitations: (teamId: string, sessionId: string) =>
    [...queryKeys.team(teamId), 'mcp-elicitations', sessionId] as const,
  mcpPrompts: (teamId: string, sessionId: string, mcpServerIds: readonly string[] = []) =>
    [...queryKeys.team(teamId), 'mcp-prompts', sessionId, ...mcpServerIds] as const,
  /** The people in one chat. */
  participants: (teamId: string, sessionId: string) =>
    [...queryKeys.team(teamId), 'participants', sessionId] as const,
  inbox: (teamId: string) => [...queryKeys.team(teamId), 'inbox'] as const,
  channelMentions: (teamId: string) => [...queryKeys.team(teamId), 'channel-mentions'] as const,
  credentialOptions: (teamId: string) => [...queryKeys.team(teamId), 'credential-options'] as const,
  /** Whether the server lets teammates bring public Bots into chats. */
  publicBots: (userId: string | undefined) => ['user', userId, 'public-bots'] as const,
  boxCapability: (userId: string | undefined) => ['user', userId, 'box-capability'] as const,
  groupQuestions: (teamId: string, channelId: string, userId: string) =>
    [...queryKeys.team(teamId), 'group-questions', channelId, userId] as const,
  groupBotPauseReview: (teamId: string, channelId: string, botId: string) =>
    ['team', teamId, 'group-bot-pause-review', channelId, botId] as const,
  channel: (teamId: string, channelId: string) =>
    [...queryKeys.team(teamId), 'channel', channelId] as const,
  bridgeReceipts: (teamId: string, userId: string, channelId: string, requestIds: string[]) =>
    [...queryKeys.channel(teamId, channelId), 'bridge-receipts', userId, requestIds] as const,
  /** One group of files a Bot posted: read through its chat, or with the team's access without one. */
  postedFiles: (teamId: string, channelId: string | undefined, groupId: string) =>
    [...queryKeys.team(teamId), 'posted-files', channelId, groupId] as const,
  /** The pictures of one group of files, with links that last minutes. */
  transferPreviews: (teamId: string, channelId: string | undefined, groupId: string) =>
    [...queryKeys.team(teamId), 'transfer-previews', channelId, groupId] as const,
  /** The Bot's checklist in its owner's private chat. */
  botChatPlan: (teamId: string, channelId: string) =>
    [...queryKeys.team(teamId), 'bot-chat-plan', channelId] as const,
  /** A conversation's last checklist, for the Work section beside it. */
  workPlan: (teamId: string, sessionId: string) =>
    [...queryKeys.team(teamId), 'work-plan', sessionId] as const,
  /** What the objects posts point to are now (#6602), each read once for every post naming it. */
  entityRefs: (teamId: string) => [...queryKeys.team(teamId), 'entity-ref'] as const,
  entityRef: (teamId: string, kind: string, id: string) =>
    [...queryKeys.entityRefs(teamId), kind, id] as const,
  /** A Task's transcript as last read, so it opens without a read first. */
  task: (teamId: string, sessionId: string) =>
    [...queryKeys.team(teamId), 'task', sessionId] as const,
  messageWindow: (teamId: string, sessionId: string, before: number, limit: number) =>
    [...queryKeys.team(teamId), accountScoped('message-window'), sessionId, before, limit] as const,
  reviewDestination: (teamId: string, userId: string, sessionId: string) =>
    [...queryKeys.team(teamId), 'review-destination', userId, sessionId] as const,
  taskPlan: (teamId: string, sessionId: string, userId: string) =>
    [...queryKeys.team(teamId), 'task-plan', sessionId, userId] as const,
  /** The computers in a team the viewer manages: they sign those computers' agents in. */
  managedComputers: (teamId: string) => [...queryKeys.team(teamId), 'managed-computers'] as const,
  runtimeInstances: (teamId: string) => [...queryKeys.team(teamId), 'runtime-instances'] as const,
  runtimeQuotas: (teamId: string) => [...queryKeys.team(teamId), 'runtime-quotas'] as const,
  runtimeQuotaHistory: (teamId: string, range: string) =>
    [...queryKeys.team(teamId), 'runtime-quota-history', range] as const,
  teamUsage: (teamId: string, query: object) =>
    [...queryKeys.team(teamId), 'team-usage', query] as const,
  /** Under `runtimeInstances`, so a change to the agents reads their status again too. */
  runtimeStatus: (teamId: string, runtimeId: string) =>
    [...queryKeys.runtimeInstances(teamId), runtimeId, 'status'] as const,
  /** The model a runtime answers with by default. Under `runtimeInstances`, like its status. */
  runtimeModel: (teamId: string, runtimeId: string) =>
    [...queryKeys.runtimeInstances(teamId), runtimeId, 'model'] as const,
  /** The models a runtime offers for the composer's @ menu. */
  runtimeMentionModels: (teamId: string, runtimeId: string) =>
    [...queryKeys.runtimeInstances(teamId), runtimeId, 'mention-models'] as const,
  runtimeMetrics: (teamId: string, runtimeId: string, hours: number) =>
    [...queryKeys.team(teamId), 'runtime-metrics', runtimeId, hours] as const,
  runtimeFallback: (teamId: string) => [...queryKeys.team(teamId), 'runtime-fallback'] as const,
  iamPermissions: (teamId: string, provider: string, id: string, principal = '') =>
    [...queryKeys.team(teamId), 'iam', provider, id, principal] as const,
  audit: (teamId: string, ...filters: (string | boolean)[]) =>
    [...queryKeys.team(teamId), 'audit', ...filters] as const,
  memoryScope: (teamId: string, scope: string) =>
    [...queryKeys.team(teamId), 'memories', scope] as const,
  /** Under `memoryScope`, so a change marks both the live and the removed list. */
  memories: (teamId: string, scope: string, state = 'live') =>
    [...queryKeys.memoryScope(teamId, scope), state] as const,
  webhooks: (teamId: string) => [...queryKeys.team(teamId), 'webhooks'] as const,
  mcpServers: (teamId: string) => [...queryKeys.team(teamId), 'mcp-servers'] as const,
  grafanaInstances: (teamId: string) => [...queryKeys.team(teamId), 'grafana'] as const,
  /** Under `grafanaInstances`, so refreshing the bindings refreshes what was read through them. */
  grafana: (teamId: string, instanceId: string, ...rest: string[]) =>
    [...queryKeys.grafanaInstances(teamId), instanceId, ...rest] as const,
  /** A Cloudflare account's resources, e.g. `cloudflare(teamId, accountId, 'pages', name)`. */
  cloudflare: (teamId: string, accountId: string, ...resource: string[]) =>
    [...queryKeys.team(teamId), 'cloudflare', accountId, ...resource] as const,
  betterStack: (teamId: string, integrationId: string, ...resource: string[]) =>
    [...queryKeys.team(teamId), 'betterstack', integrationId, ...resource] as const,
  /** The signed-in user's vault: its devices, and its item names. */
  vault: (userId: string) => ['user', userId, 'vault'] as const,
  vaultItems: (userId: string) => [...queryKeys.vault(userId), 'items'] as const,
  /** The signed-in member's own data. Leaving an account reloads every window, so it is not
   *  keyed by member. */
  me: () => ['me'] as const,
  personalCredentials: () => [...queryKeys.me(), 'personal-credentials'] as const,
  signInSessions: () => [...queryKeys.me(), 'sign-in-sessions'] as const,
  /** What agents ran on this computer. */
  deviceAudit: () => ['device', 'audit'] as const,
  /** A cloud resource list, by its `withResourceListCache` key. */
  resourceList: (cacheKey: string) => ['resource-list', cacheKey] as const,
  /** A bucket's objects, scoped by the bucket list's key, which names the team, account and role. */
  s3Bucket: (scope: string, bucket: string) => ['aws-s3', scope, bucket] as const,
  s3Objects: (scope: string, bucket: string, prefix: string) =>
    [...queryKeys.s3Bucket(scope, bucket), 'objects', prefix] as const,
  s3Object: (scope: string, bucket: string, key: string, part: 'preview' | 'download-url') =>
    [...queryKeys.s3Bucket(scope, bucket), part, key] as const,
  /** One Lambda function's reads, scoped like `s3Bucket`. */
  lambda: (scope: string, region: string, name: string, ...part: (string | number)[]) =>
    ['aws-lambda', scope, region, name, ...part] as const,
  cloudWatchAlarm: (scope: string, arn: string, ...part: (string | number)[]) =>
    ['aws-cloudwatch-alarm', scope, arn, ...part] as const,
  /** CloudWatch metrics for one region, scoped like `s3Bucket`. */
  cloudWatchMetrics: (scope: string, region: string, ...part: (string | number)[]) =>
    ['aws-cloudwatch-metrics', scope, region, ...part] as const,
  complianceTests: (teamId: string, provider: string, integrationId: string) =>
    [...queryKeys.team(teamId), 'compliance-tests', provider, integrationId] as const,
}
