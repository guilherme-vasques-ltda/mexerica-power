// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { keepFirstSessionPick } from '@/lib/agent/db/conversations-runtime'
import { liveAttachment } from '@/lib/agent/db/shared'
import { sameRuntimeUrl } from '@/lib/agent/devices/local-runtime/address'
import { runtimeTurnEnded } from '@/lib/agent/session-released'
import { AppError } from '@/lib/errors'
import { logEvent, normalizeError } from '@/lib/observability'
import { assertTopicModelSelection } from '@/mexerica/bot-topics/model'
import { runPrewarm, shouldPrewarm } from '@/mexerica/model-config/prewarm'

import { resolveConversationChatRuntime } from './conversation-chat-route'
import { OpenAbAcpClient } from './openab-acp-client'
import { OpenAbRpcError } from './openab-acp-errors'
import { runtimeModelCatalog } from './runtime-models'
import { catalogState, namedModel } from './session-config-catalog'
import { displayedPick, parseSessionConfigOptions } from './session-config-options'
import { clearReplacedPick, storeSessionConfig } from './session-config-record'
import { refusedConfigWrite } from './session-config-refusal'
import { sessionConfigRestoreContext } from './session-config-restore'

import type { RuntimeDefaults } from './openab-acp-session'
import type { CatalogFor } from './session-config-catalog'
import type { SessionConfigSelection, SessionConfigState } from './session-config-options'
import type { TeamRuntimeEndpoint } from './team-openab-runtime'
import type { AgentConversation } from '@/lib/agent/db'
import type { SettingsChangeBy } from '@/lib/agent/db/settings-history'

export async function controlSessionConfig(
  client: Pick<OpenAbAcpClient, 'getSessionConfigOptions' | 'setSessionConfigOption'>,
  sessionId: string,
  selection?: SessionConfigSelection,
): Promise<SessionConfigState> {
  try {
    const options = parseSessionConfigOptions(
      (await client.getSessionConfigOptions(sessionId)).configOptions,
    )

    if (!selection) return { status: options.length ? 'ready' : 'unsupported', options }
    // The chip lists the runtime's catalog, which names each control by its kind.
    const option =
      options.find((entry) => entry.id === selection.configId) ??
      options.find((entry) => entry.kind === selection.configId)

    if (!option?.options.some((entry) => entry.value === selection.value)) {
      throw new AppError(
        400,
        'invalid_runtime_config',
        'This model setting is no longer available. Refresh and try again.',
      )
    }
    const updated = parseSessionConfigOptions(
      (await client.setSessionConfigOption(sessionId, option.id, selection.value)).configOptions,
    )

    return { status: updated.length ? 'ready' : 'unsupported', options: updated }
  } catch (error) {
    if (error instanceof OpenAbRpcError) {
      const status =
        error.code === -32004
          ? 'dormant'
          : error.code === -32005
            ? 'busy'
            : error.code === -32601
              ? 'unsupported'
              : null

      if (status && !selection) return { status, options: [] }
      if (status)
        throw new AppError(
          409,
          'runtime_config_unavailable',
          status === 'busy'
            ? 'Wait for the current reply to finish before changing model settings.'
            : 'The agent session could not be restored. Refresh and try again.',
          { status },
        )
    }
    throw refusedConfigWrite(error, selection)
  }
}

export async function restoreSessionConfigForWrite(
  client: Pick<OpenAbAcpClient, 'getSessionConfigOptions' | 'setSessionConfigOption'>,
  sessionId: string,
  ownerUserId: string,
  viewerUserId: string | undefined,
  restoreContext: () => Promise<Record<string, unknown>>,
): Promise<SessionConfigState> {
  const state = await controlSessionConfig(client, sessionId)

  if (state.status !== 'dormant' || viewerUserId !== ownerUserId) return state
  try {
    const restored = await client.getSessionConfigOptions(sessionId, await restoreContext())
    const options = parseSessionConfigOptions(restored.configOptions)

    return { status: options.length ? 'ready' : 'unsupported', options }
  } catch (error) {
    if (error instanceof AppError) throw error
    if (error instanceof OpenAbRpcError && error.code === -32005)
      return { status: 'busy', options: [] }
    if (error instanceof OpenAbRpcError && error.code === -32601)
      return { status: 'unsupported', options: [] }

    throw Object.assign(
      new AppError(
        409,
        'runtime_config_unavailable',
        'The saved session could not be restored. Try again.',
      ),
      { cause: error },
    )
  }
}

/**
 * `by` says who makes a `selection` and from where; absent, the viewer through the picker.
 * `writing`: the viewer started to write in the chat, so a message is likely to follow.
 */
export async function conversationSessionConfig(
  conversation: AgentConversation,
  selection?: SessionConfigSelection,
  viewerUserId?: string,
  by: SettingsChangeBy = { actorId: viewerUserId ?? 'system', via: 'picker' },
  writing = false,
): Promise<SessionConfigState> {
  assertTopicModelSelection(conversation.botTopicModel, selection)
  const attachment = liveAttachment(conversation)

  if (!conversation.teamId) return { status: 'unsupported', options: [] }
  if (!attachment) return await initialSessionConfig(conversation, selection, viewerUserId, by)
  const catalogFor = runtimeCatalog(conversation, viewerUserId)

  if (!selection) {
    if (await shouldPrewarm(conversation, viewerUserId, writing))
      prewarmSession(conversation, attachment)

    return namedModel(
      await sessionConfigView(displayedPick(attachment, conversation.agentRuntime), catalogFor),
      attachment,
    )
  }
  const picked = await applySessionConfig(conversation, attachment, selection, viewerUserId, by)

  return await sessionConfigView(picked, catalogFor)
}

export function runtimeCatalog(
  { teamId, runtimeId }: Pick<AgentConversation, 'runtimeId' | 'teamId'>,
  viewerUserId?: string,
): CatalogFor {
  return teamId && runtimeId
    ? (model) => runtimeModelCatalog(teamId, runtimeId, model, viewerUserId)
    : undefined
}

/**
 * A started conversation's chip: the runtime's own list with the session's
 * settings as current values. The session is never asked, so the list is the
 * same whether or not a reply is running (it cannot answer while one runs).
 */
export async function sessionConfigView(
  picked: RuntimeDefaults,
  catalogFor: CatalogFor,
): Promise<SessionConfigState> {
  const { status, options, reason } = await catalogState(picked, catalogFor, true)

  return { status: status === 'dormant' ? 'ready' : status, options, ...(reason ? { reason } : {}) }
}

// Before attachment, choices come from the catalog. A change saves the effort
// and fast mode the session will start on with it, never a model alone.
async function initialSessionConfig(
  conversation: AgentConversation,
  selection: SessionConfigSelection | undefined,
  viewerUserId: string | undefined,
  by: SettingsChangeBy,
): Promise<SessionConfigState> {
  const stored = conversation.initialSessionConfig ?? {}
  const { status, options, kept, reason } = await catalogState(
    selection ? { ...stored, [selection.configId]: selection.value } : stored,
    runtimeCatalog(conversation, viewerUserId),
  )

  if (selection && status === 'offline')
    throw new AppError(409, 'runtime_unavailable', 'The conversation’s agent is unavailable.')
  if (
    selection &&
    options.find((option) => option.id === selection.configId)?.currentValue !== selection.value
  )
    throw new AppError(
      400,
      'invalid_runtime_config',
      'This model setting is no longer available. Refresh and try again.',
    )
  // Reading a catalog must not erase a saved choice it no longer offers.
  if (selection && JSON.stringify(kept) !== JSON.stringify(stored))
    await keepFirstSessionPick(conversation.sessionId, conversation.teamId, kept, by)

  return { status, options, ...(reason ? { reason } : {}) }
}

function prewarmSession(
  conversation: AgentConversation,
  attachment: NonNullable<ReturnType<typeof liveAttachment>>,
) {
  const id = attachment.openabSessionId
  const { userId, sessionId } = conversation
  const startedAt = Date.now()

  runPrewarm(sessionId, () =>
    withSessionClient(conversation, attachment, (client, endpoint) =>
      restoreSessionConfigForWrite(client, id, userId, userId, () =>
        sessionConfigRestoreContext(conversation, endpoint),
      ),
    )
      .catch((error: unknown) => {
        // A prewarm is only a head start: the next prompt restores the session
        // itself and reports what fails then. An unavailable runtime says nothing
        // more; any other miss, as while the runtime is busy with a turn or
        // restarting, is a warning.
        if (!(error instanceof AppError))
          logEvent('warn', 'agent.session.prewarm_failed', {
            ...normalizeError(error),
            session_id: sessionId,
          })
      })
      // A message the busy runtime left in the queue starts now, not on the queue's next look.
      .then(() => {
        void runtimeTurnEnded(userId, sessionId, { startedAt, endedAt: Date.now() })
      }),
  )
}

/**
 * A change goes to the live session, and what it confirms becomes the session's
 * settings: shown from then on, and applied again if the session is recreated.
 */
async function applySessionConfig(
  conversation: AgentConversation,
  attachment: NonNullable<ReturnType<typeof liveAttachment>>,
  selection: SessionConfigSelection,
  viewerUserId: string | undefined,
  by: SettingsChangeBy,
): Promise<RuntimeDefaults> {
  const options = await withSessionClient(conversation, attachment, async (client, endpoint) => {
    await restoreSessionConfigForWrite(
      client,
      attachment.openabSessionId,
      conversation.userId,
      viewerUserId,
      () => sessionConfigRestoreContext(conversation, endpoint),
    )

    return (await controlSessionConfig(client, attachment.openabSessionId, selection)).options
  })

  const queued = await storeSessionConfig(
    conversation.sessionId,
    conversation.teamId,
    attachment.openabSessionId,
    options,
    by,
  )
  const current = await clearReplacedPick(
    conversation.sessionId,
    conversation.teamId,
    attachment,
    options,
    selection.configId,
    by,
  )

  return displayedPick({ ...current, sessionConfig: options, ...queued }, conversation.agentRuntime)
}

async function withSessionClient<T>(
  conversation: AgentConversation,
  attachment: NonNullable<ReturnType<typeof liveAttachment>>,
  use: (client: OpenAbAcpClient, endpoint: TeamRuntimeEndpoint) => Promise<T>,
): Promise<T> {
  const { endpoint } = await resolveConversationChatRuntime(conversation.teamId, conversation)

  // The stored address drops `actor`, which a teammate's computer adds to the live one.
  if (!sameRuntimeUrl(endpoint.url, attachment.runtimeUrl))
    throw new AppError(409, 'runtime_unavailable', 'The conversation’s agent is unavailable.')
  // Do not session/resume here: it would claim the live output sink from
  // another backend replica. This connection only writes configuration.
  const client = await OpenAbAcpClient.connect({
    ...endpoint,
    callTimeoutMs: 100_000,
  })

  try {
    await client.initialize()

    return await use(client, endpoint)
  } finally {
    client.close()
  }
}
