import { resolveConversationChatRuntime } from '@/lib/claude-code-preview/agent-chat-runtime'
import {
  attachmentsUnavailable,
  relayResponsesAttachments,
  responsesAttachmentIntent,
} from '@/mexerica/engine/responses-attachments'

import { launchAcceptedChatTurn } from './chat-post-run'
import { appendAgentRunFrame } from './run-frames'
import { queueForOfflineComputer } from './session-queue-offline'
import { isQueued, queueForSignIn } from './session-queue-sign-in'

export {
  attachmentsUnavailable,
  hasLegacyResponsesMedia,
  responsesAttachmentIntent,
} from '@/mexerica/engine/responses-attachments'

export async function resolveChatTurnRuntime(
  resume: Parameters<typeof queueForSignIn>[0] & { teamId: string | undefined; sessionId: string },
  direct: boolean,
  /** Mexerica: a request that waits for a plan is never queued, since a queue would not keep its lock. */
  planned = false,
) {
  const { teamId, conversation, userId, sessionId, body } = resume
  const runtime =
    (direct || planned ? null : await queueForSignIn(resume)) ??
    (await resolveConversationChatRuntime(teamId, conversation, {
      userId,
      sessionId,
      ...(body.agentRuntime ? { runtime: body.agentRuntime } : {}),
      ...(body.runtimeId ? { runtimeId: body.runtimeId } : {}),
    }).catch((error: unknown) => {
      if (direct || planned) throw error

      return queueForOfflineComputer(error, resume)
    }))

  if (direct && (isQueued(runtime) || runtime.runtime !== 'mexerica-engine'))
    throw attachmentsUnavailable()

  return runtime
}

export function launchChatWithAttachments(
  intent: ReturnType<typeof responsesAttachmentIntent>,
  args: Parameters<typeof launchAcceptedChatTurn>[0],
) {
  return relayResponsesAttachments(
    intent,
    (coverage) => {
      const frame = { type: 'data-responses-attachment-coverage', data: { version: 1, coverage } }

      appendAgentRunFrame(args.run, `data: ${JSON.stringify(frame)}\n\n`)
    },
    () => launchAcceptedChatTurn(args),
  )
}
