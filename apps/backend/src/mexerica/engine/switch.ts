// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isLiveBotOf } from '@/lib/agent/db/read-state'
import { updateConversationSettings } from '@/lib/agent/db/settings-history'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeMovedSession } from '@/lib/claude-code-preview/conversation-runtime-move'
import { listRuntimeInstances } from '@/lib/claude-code-preview/runtime-catalog'
import { AppError } from '@/lib/errors'

import { chooseEngine, requireEngineEnabled, unavailable } from './choice'
import { busy, whileIdle } from './idle'
import { choosePi, engineTopics, piModels, piMove, piTopics } from './pi-move'
import { recoverEngine } from './recovery'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { RuntimeDefaults } from '@/lib/claude-code-preview/openab-acp-session'
import type { RuntimeInstance } from '@/lib/claude-code-preview/runtime-instances'
import type { Filter } from 'mongodb'

type Request = {
  userId: string
  sessionId: string
  teamId: string
  runtimeId: string
  fromRuntimeId: string
  recover?: boolean
  /** Goes only if the Agent and its topics keep the AI they are on. */
  sameModel?: boolean
}

export const engineStore = {
  read: async ({ sessionId, teamId, userId }: Request): Promise<AgentConversation | null> =>
    agentConversations().findOne({ sessionId, teamId, userId }),
  write: updateConversationSettings,
  catalog: listRuntimeInstances,
  idle: whileIdle,
  close: closeMovedSession,
  models: piModels,
  engineTopics,
  piTopics,
}

type PiStore = 'models' | 'engineTopics' | 'piTopics'
type Choice = {
  selection: Pick<AgentConversation, 'runtimeId' | 'runtimeLabel' | 'agentRuntime'>
  config?: RuntimeDefaults
  previous?: NonNullable<AgentConversation['mexericaPreviousEngine']>
}

function endpoints(instances: RuntimeInstance[], request: Request) {
  const source = instances.find((item) => item.id === request.fromRuntimeId)
  const target = instances.find((item) => item.id === request.runtimeId)

  if (!target) throw unavailable()

  return { source, target }
}

/** Moves one idle conversation, only while it is still the one that was read. */
async function place(
  row: AgentConversation,
  { selection, config }: Choice,
  own: {
    filter: Filter<AgentConversation>
    set: Partial<AgentConversation>
    unset: Partial<Record<keyof AgentConversation, ''>>
  },
  deps: Pick<typeof engineStore, 'write' | 'close'>,
) {
  const { teamId = '', sessionId, userId, runtimeId } = row
  const now = new Date()
  const oldUrl = row.claudeCodePreview?.runtimeUrl
  const saved = await deps.write(
    {
      teamId,
      sessionId,
      userId,
      runtimeId,
      agentRuntime: row.agentRuntime,
      settingsRevision: row.settingsRevision ?? { $exists: false },
      kind: { $ne: 'channel' },
      archivedAt: { $exists: false },
      workspace: row.workspace ?? { $exists: false },
      'inputRequests.status': { $ne: 'open' },
      'claudeCodePreviewContext.activeTurnKey': { $exists: false },
      'claudeCodePreviewContext.activeScheduledTriggerId': { $exists: false },
      $or: [
        { runtimeOperation: { $exists: false } },
        { 'runtimeOperation.expiresAt': { $lte: now } },
      ],
      ...own.filter,
    },
    {
      $set: {
        ...selection,
        ...own.set,
        ...(config ? { initialSessionConfig: config } : {}),
        runtimeMigration: {
          fromRuntimeId: runtimeId,
          toRuntimeId: selection.runtimeId ?? '',
          movedAt: now,
          movedBy: userId,
        },
      },
      ...(oldUrl ? { $addToSet: { previousRuntimeUrls: oldUrl } } : {}),
      $unset: {
        ...own.unset,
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
}

const ownBot: Filter<AgentConversation> = { avatar: { $type: 'string' } }

// The old session ends only after the new address, model and return choice are durable.
export async function switchEngine(
  request: Request,
  given: Omit<typeof engineStore, PiStore> &
    Partial<Pick<typeof engineStore, PiStore>> = engineStore,
) {
  requireEngineEnabled()
  const deps = { ...engineStore, ...given }
  const { teamId, userId, fromRuntimeId } = request
  const bot = await deps.read(request)

  if (!isLiveBotOf(bot, userId, teamId)) throw new AppError(404, 'not_found', 'Bot not found.')
  const pi = request.recover ? undefined : piMove(fromRuntimeId, request.runtimeId)
  // The Agent is already back and a topic is not: the return was cut, and asking again ends it.
  const back = pi === 'to-engine' && bot.runtimeId === request.runtimeId

  if (bot.runtimeId !== fromRuntimeId && !back) throw busy()
  if (bot.workspace && pi !== 'to-engine') throw unavailable()
  let topics: AgentConversation[] = []
  const list = async () => {
    if ((await deps.read(request))?.runtimeId !== bot.runtimeId) throw busy()
    topics =
      pi === 'to-pi'
        ? await deps.engineTopics(bot)
        : await deps.piTopics(bot, fromRuntimeId, request.runtimeId)
    if (back && !topics.length) throw busy()

    return topics
  }

  const change = async () => {
    const catalog = await deps.catalog(teamId, userId, true)
    const { source, target } = endpoints(catalog, request)

    if (pi) {
      const rows = pi === 'to-pi' ? [...topics, bot] : [bot, ...topics]

      return movePi(bot, back ? topics : rows, source, target, deps, request.sameModel)
    }
    const choice: Choice = request.recover
      ? recoverEngine(bot, source, target, catalog)
      : chooseEngine(bot, source, target)
    const { previous } = choice

    await place(
      bot,
      choice,
      {
        filter: ownBot,
        set: previous ? { mexericaPreviousEngine: previous } : {},
        unset: previous ? {} : { mexericaPreviousEngine: '' },
      },
      deps,
    )

    return choice.selection
  }

  return deps.idle(bot, change, undefined, request.recover, pi && list)
}

/**
 * A topic answers on Pi whichever of the two its Agent is on, but on the engine only beside it. So
 * topics leave the engine first and return last: stopping midway leaves every one answering, and the
 * same request again moves the ones left.
 */
async function movePi(
  bot: AgentConversation,
  rows: AgentConversation[],
  source: RuntimeInstance | undefined,
  target: RuntimeInstance,
  deps: typeof engineStore,
  sameModel?: boolean,
) {
  // Every choice is made before the first write: one model the destination lacks moves nothing.
  const moves = []

  for (const row of rows)
    moves.push({ row, choice: await choosePi(row, source, target, deps.models, sameModel) })
  for (const { row, choice } of moves) {
    const { workspace, back, selection, config } = choice
    const topicModel = row.botTopicModel && config.model

    await place(
      row,
      choice,
      {
        filter: row === bot ? ownBot : { botTopicOf: bot.sessionId },
        set: {
          mexericaPiMove: back,
          ...(workspace ? { workspace } : {}),
          ...(topicModel
            ? { botTopicModel: { runtimeId: selection.runtimeId, modelId: topicModel } }
            : {}),
        },
        unset: row.workspace ? { workspace: '' } : {},
      },
      deps,
    )
  }

  return { runtimeId: target.id, runtimeLabel: target.label, agentRuntime: target.provider }
}
