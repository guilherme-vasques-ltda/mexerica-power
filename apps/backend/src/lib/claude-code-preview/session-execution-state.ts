// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the origin's file plus the Mexerica changes */
import { liveAttachment } from '@/lib/agent/db/shared'
import { sameRuntimeUrl } from '@/lib/agent/devices/local-runtime/address'
import { createMessageMetadata } from '@/lib/agent/message-attribution'
import { attributionHeader } from '@/lib/agent/message-metadata'
import { recordSteerSender, takeSteerSender } from '@/lib/agent/steer-senders'
import { AppError } from '@/lib/errors'
import { stampBotPass } from '@/mexerica/bot-questions/stamp'
import { isMissingTool } from '@/mexerica/computer-wait/agent-reachability'
import { deliverFencedSteer } from '@/mexerica/connector-provenance-steer'
import { ownSteer } from '@/mexerica/own-request/own-request'
import { heldOnPi } from '@/mexerica/engine/pi-switch'
import { sharedSessionState } from '@/mexerica/shared-control/session-state'
import { joinAgentWriting } from '@/mexerica/chrome-extension/agent-wrote'
import { beforeVaultSteer } from '@/mexerica/vault-openings/turn'
import { withZipContents } from '@/mexerica/zip/attached-zips'

import { resolveConversationChatRuntime } from './conversation-chat-route'
import { OpenAbAcpClient } from './openab-acp-client'
import { OpenAbRpcError } from './openab-acp-errors'
import { materializeRuntimeAttachments, runtimeAttachments } from './runtime-attachments'
import { parseSessionExecutionState } from './runtime-execution-snapshot'
import { rememberRuntimeState } from './runtime-state-store'
import { withSessionDesktops } from './session-desktops'
import { steerNotInjected, steerRejected, steerRefusal } from './steer-refusal'
import { steeringText } from './steering-receipt'
import { cancelRuntimeTurn } from './turn-cancel'

import type { RuntimeAttachment } from './runtime-attachments'
import type { SessionExecutionState } from './runtime-execution-snapshot'
import type { CliTokenPrincipal } from '@/lib/identity/cli-tokens'
import type { AgentConversation } from '@/lib/agent/db'
import type { MessageMetadata } from '@/lib/agent/message-metadata'

/** No live session to report on: the next prompt starts or restores one. */
export const READY_FOR_NEXT_MESSAGE: SessionExecutionState = {
  state: 'dormant',
  schemaVersion: 2,
  phase: 'dormant',
  actions: { send: true, cancel: false, steer: false, reply: false },
}

/** A read-only control connection: never resume, restore, prompt, or claim an output sink. */
type ExecutionStateConversation = Pick<
  AgentConversation,
  | 'teamId'
  | 'sessionId'
  | 'userId'
  | 'agentRuntime'
  | 'runtimeId'
  | 'claudeCodePreview'
  | 'runtimeMigration'
  | 'mexericaRewoundAt'
> &
  Partial<Pick<AgentConversation, 'messageCount'>>

/** The runtime's own state, plus the desktops the conversation holds on its Box. */
export async function conversationExecutionState(
  conversation: ExecutionStateConversation,
  onMissingTool?: () => void,
): Promise<SessionExecutionState> {
  // Polled, so it waits briefly. Only an agent out of reach lost its link; one refused (disabled, signed out, removed) meets that reason when a send starts.
  const state = await probeExecutionState(conversation, 3_000).catch((error: unknown) => {
    if (onMissingTool && isMissingTool(error)) onMissingTool()
    const code = error instanceof AppError || error instanceof OpenAbRpcError ? error.code : null

    return error instanceof AppError && error.status < 500 && code !== 'runtime_offline'
      ? READY_FOR_NEXT_MESSAGE
      : ({ state: code === -32601 ? 'unsupported' : 'disconnected' } as const)
  })

  const shown = await withSessionDesktops(state, conversation)

  return (await heldOnPi(conversation)) ? { ...shown, modelOff: true } : shown
}

/**
 * Prompt admission must retain probe failures rather than treating them as runtime state.
 * It also keeps the default deadlines: a computer's tunnel can be slow to open a stream and
 * slow to answer the first call after it reconnects, and admission failing loses the turn
 * (a scheduled one is not retried). The prompt that follows waits that long anyway. Only the
 * polled status read, which falls back to 'disconnected', passes a short one.
 * `created`: this turn just made the session. Nothing was ever sent to it, so its answer is
 * known, but who may use its computer is still checked.
 */
export async function probeExecutionState(
  conversation: ExecutionStateConversation,
  timeoutMs?: number,
  { created }: { created?: boolean } = {},
): Promise<SessionExecutionState> {
  const attachment = liveAttachment(conversation)

  if (!conversation.teamId) return { state: 'disconnected' }
  // A freshly created Bot has a durable shell but no native Task session yet.
  // Only its first prompt creates that session; probing a placeholder session
  // reports a lost connection and prevents clients from sending that prompt.
  if (!attachment && conversation.messageCount === 0) return READY_FOR_NEXT_MESSAGE
  // A move clears the attachment; only the next prompt can create its replacement.
  // Keep probing legacy conversations with history: they may have an untracked session.
  // So does a rewind (MEP-1551).
  if (!attachment && (conversation.runtimeMigration || conversation.mexericaRewoundAt))
    return READY_FOR_NEXT_MESSAGE
  let client: OpenAbAcpClient | undefined

  try {
    const { endpoint } = await resolveConversationChatRuntime(conversation.teamId, conversation, {
      purpose: 'control',
    })

    if (!endpoint || (attachment && !sameRuntimeUrl(endpoint.url, attachment.runtimeUrl)))
      return { state: 'disconnected' }
    if (created) return READY_FOR_NEXT_MESSAGE
    const nativeSessionId =
      attachment?.openabSessionId ?? 'sess_00000000-0000-0000-0000-000000000000'
    let snapshot = await sharedSessionState(conversation.teamId, endpoint, nativeSessionId)

    if (!snapshot) {
      client = await OpenAbAcpClient.connect({
        ...endpoint,
        connectTimeoutMs: timeoutMs,
        callTimeoutMs: timeoutMs,
      })
      await client.initialize()
      snapshot = await client.getSessionExecutionState(nativeSessionId)
    }
    const state = parseSessionExecutionState(snapshot)

    if (attachment)
      rememberRuntimeState(
        conversation.teamId,
        attachment.openabSessionId,
        state,
        conversation.sessionId,
      )

    // A continuation parked on a lost output connection moves again only when
    // a prompt reattaches it (runClaudeCodePreviewPrompt). The runtime says
    // send:false; the clients wait for send:true before prompting; so nothing
    // ever reattached it. Say what the backend will do: accept the prompt.
    if (state.schemaVersion === 2 && state.phase === 'resume_disconnected' && state.actions)
      return { ...state, actions: { ...state.actions, send: true } }

    return state
  } finally {
    client?.close()
  }
}

/** Send control over a separate connection; never depend on a backend stream lease. */
export async function cancelConversationRuntime(conversation: AgentConversation): Promise<void> {
  const attachment = liveAttachment(conversation)

  if (!attachment || !conversation.teamId) return
  const { endpoint } = await resolveConversationChatRuntime(conversation.teamId, conversation, {
    purpose: 'control',
  })

  if (!endpoint || !sameRuntimeUrl(endpoint.url, attachment.runtimeUrl))
    throw new Error('Conversation runtime changed')
  await cancelRuntimeTurn(endpoint, conversation, attachment.openabSessionId)
}

/**
 * Writes a secret the user typed into a file on the conversation's runtime and
 * returns its path. It rides the attachment program as an inline data URL, so
 * the value never lands in the transcript, the database or object storage.
 */
/** Puts files on the conversation's live runtime and returns their local paths. */
export async function placeOnConversationRuntime(
  conversation: AgentConversation,
  files: RuntimeAttachment[],
  userId: string,
  secret = false,
): Promise<string[]> {
  const attachment = liveAttachment(conversation)

  if (!attachment || !conversation.teamId)
    throw new AppError(409, 'runtime_unavailable', 'This conversation has no running agent')
  const { endpoint } = await resolveConversationChatRuntime(conversation.teamId, conversation, {
    purpose: 'control',
    userId,
  })

  if (!endpoint || !sameRuntimeUrl(endpoint.url, attachment.runtimeUrl))
    throw new AppError(409, 'runtime_unavailable', 'Conversation runtime changed')
  const placed = await materializeRuntimeAttachments(
    conversation.teamId,
    conversation.userId,
    endpoint,
    files,
    secret,
  )

  return placed.map((file) => {
    // file:///C:/x on a Windows computer, file:///tmp/x elsewhere.
    const path = decodeURIComponent(new URL(file.uri).pathname)

    return /^\/[A-Za-z]:\//u.test(path) ? path.slice(1) : path
  })
}

export async function putConversationSecret(
  conversation: AgentConversation,
  secret: { name: string; value: string; userId: string },
): Promise<string> {
  const bytes = Buffer.from(secret.value, 'utf8')
  const [path] = await placeOnConversationRuntime(
    conversation,
    [
      {
        name: secret.name,
        url: `data:application/octet-stream;base64,${bytes.toString('base64')}`,
        size: bytes.length,
      },
    ],
    secret.userId,
    true,
  )

  return path!
}

/** Deliver to the existing native turn. No queue, resume, or prompt fallback. */
export async function steerConversationRuntime(
  conversation: AgentConversation,
  steer: {
    text: string
    groupId?: string
    userId: string
    deviceId?: string
    cliToken?: CliTokenPrincipal
    metadata?: MessageMetadata
    keepDirectOwnerProvenance?: boolean
    startsQuestionChain?: string[]
    /** Mexerica: a waiting message that an Agent wrote, whoever sends it in. */
    agentWritten?: boolean
    expectedTurnKey?: string
  },
  messageId: string,
): Promise<string> {
  const attachment = liveAttachment(conversation)

  if (!attachment || !conversation.teamId) throw steerRefusal({ reason: 'no_runtime_session' })
  const { endpoint } = await resolveConversationChatRuntime(conversation.teamId, conversation, {
    purpose: 'steer',
    userId: steer.userId,
  })

  if (!endpoint || !sameRuntimeUrl(endpoint.url, attachment.runtimeUrl))
    throw new Error('Conversation runtime changed')
  const files = steer.groupId
    ? await runtimeAttachments([{ type: 'transfer-upload', groupId: steer.groupId }], {
        teamId: conversation.teamId,
        userId: steer.userId,
        sessionId: conversation.sessionId,
      })
    : []
  const attachments = await withZipContents(
    steer.userId,
    files,
    materializeRuntimeAttachments(conversation.teamId, conversation.userId, endpoint, files),
  )
  const text = steeringText(
    steer.text,
    files.map((file) => file.name),
  )
  const metadata = {
    ...(steer.metadata ??
      (await createMessageMetadata(steer.userId, 'nuphos', steer.deviceId, steer.cliToken))),
    ...(steer.startsQuestionChain ? { startsQuestionChain: steer.startsQuestionChain } : {}),
    ...(steer.agentWritten ? { agentWritten: true as const } : {}),
  }

  const turnKey = steer.expectedTurnKey ?? conversation.claudeCodePreviewContext?.activeTurnKey

  await joinAgentWriting(conversation.sessionId, turnKey, metadata)
  await beforeVaultSteer(conversation, metadata)
  const client = await OpenAbAcpClient.connect({
    ...endpoint,
    connectTimeoutMs: 3_000,
    callTimeoutMs: 15_000,
  })
  const { sessionId } = conversation
  const lead = attributionHeader(messageId, metadata)
  const by = ownSteer(conversation.userId, endpoint, { metadata, actorUserId: steer.userId })

  await recordSteerSender(sessionId, messageId, metadata)
  try {
    await client.initialize()
    await deliverFencedSteer({
      sessionId,
      expectedTurnKey: turnKey,
      messageId,
      keepDirectOwnerProvenance: steer.keepDirectOwnerProvenance,
      send: (id) =>
        client.steerSession(attachment.openabSessionId, text, messageId, attachments, lead, id, by),
      checkRefused: steerNotInjected,
    })
  } catch (error) {
    await takeSteerSender(sessionId, messageId)
    throw steerRejected(error)
  } finally {
    client.close()
  }
  if (turnKey && metadata.startsQuestionChain)
    await stampBotPass({ sessionId, teamId: conversation.teamId, turnKey }, [
      { id: messageId, metadata },
    ])

  return text
}
