// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isLiveBotOf } from '@/lib/agent/db/read-state'
import { updateConversationSettings } from '@/lib/agent/db/settings-history'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeMovedSession } from '@/lib/claude-code-preview/conversation-runtime-move'
import { listRuntimeInstances } from '@/lib/claude-code-preview/runtime-catalog'
import { AppError } from '@/lib/errors'

import { chooseEngine, requireEngineEnabled, unavailable } from './choice'
import { busy, whileIdle } from './idle'
import { recoverEngine } from './recovery'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { RuntimeInstance } from '@/lib/claude-code-preview/runtime-instances'

type Request = {
  userId: string
  sessionId: string
  teamId: string
  runtimeId: string
  fromRuntimeId: string
  recover?: boolean
}

const store = {
  read: async ({ sessionId, teamId, userId }: Request): Promise<AgentConversation | null> =>
    agentConversations().findOne({ sessionId, teamId, userId }),
  write: updateConversationSettings,
  catalog: listRuntimeInstances,
  idle: whileIdle,
  close: closeMovedSession,
}

function endpoints(instances: RuntimeInstance[], request: Request) {
  const source = instances.find((item) => item.id === request.fromRuntimeId)
  const target = instances.find((item) => item.id === request.runtimeId)

  if (!target) throw unavailable()

  return { source, target }
}

// The old session ends only after the new address, model and return choice are durable.
export async function switchEngine(request: Request, deps = store) {
  requireEngineEnabled()
  const { teamId, sessionId, userId, fromRuntimeId } = request
  const bot = await deps.read(request)

  if (!isLiveBotOf(bot, userId, teamId)) throw new AppError(404, 'not_found', 'Bot not found.')
  if (bot.runtimeId !== fromRuntimeId) throw busy()
  if (bot.workspace) throw unavailable()

  const change = async () => {
    const catalog = await deps.catalog(teamId, userId, true)
    const { source, target } = endpoints(catalog, request)
    const { selection, config, previous } = request.recover
      ? recoverEngine(bot, source, target, catalog)
      : chooseEngine(bot, source, target)
    const now = new Date()
    const oldUrl = bot.claudeCodePreview?.runtimeUrl
    const saved = await deps.write(
      {
        teamId,
        sessionId,
        userId,
        runtimeId: fromRuntimeId,
        agentRuntime: bot.agentRuntime,
        settingsRevision: bot.settingsRevision ?? { $exists: false },
        avatar: { $type: 'string' },
        kind: { $ne: 'channel' },
        archivedAt: { $exists: false },
        workspace: { $exists: false },
        'inputRequests.status': { $ne: 'open' },
        'claudeCodePreviewContext.activeTurnKey': { $exists: false },
        'claudeCodePreviewContext.activeScheduledTriggerId': { $exists: false },
        $or: [
          { runtimeOperation: { $exists: false } },
          { 'runtimeOperation.expiresAt': { $lte: now } },
        ],
      },
      {
        $set: {
          ...selection,
          ...(previous ? { mexericaPreviousEngine: previous } : {}),
          ...(config ? { initialSessionConfig: config } : {}),
          runtimeMigration: {
            fromRuntimeId,
            toRuntimeId: target.id,
            movedAt: now,
            movedBy: userId,
          },
        },
        ...(oldUrl ? { $addToSet: { previousRuntimeUrls: oldUrl } } : {}),
        $unset: {
          ...(!previous ? { mexericaPreviousEngine: '' as const } : {}),
          ...(!config ? { initialSessionConfig: '' as const } : {}),
          claudeCodePreview: '',
          claudeCodePreviewContext: '',
          pendingUnsignedSteers: '',
          runtimeFallback: '',
          modelFallback: '',
          instructionsDigest: '',
        },
      },
      { actorId: userId, via: 'runtime_move', client: 'desktop' },
    )

    if (!saved.matchedCount) throw busy()
    deps.close(teamId, sessionId)

    return selection
  }

  return deps.idle(bot, change, undefined, request.recover)
}
