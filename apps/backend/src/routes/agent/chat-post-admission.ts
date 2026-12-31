// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { refusal } from '@/lib/claude-code-preview/runtime-refusal'
import { conversationExecutionState } from '@/lib/claude-code-preview/session-execution-state'
import { assertTopicPickCurrent } from '@/mexerica/bot-topics/repick'
import { prewarmSettled } from '@/mexerica/model-config/prewarm'

import { awaitAdoptedPreviewRun, resolvePreviewWaitFromChat } from './chat-preview-resume'
import { handleExistingRun, resumeFromRedisOrThrow } from './chat-resume'
import { claimAgentRunForSession } from './run-registry'
import { admitRuntimeChat } from './runtime-chat-admission'
import { admitQueueableChat, queuedChatReply } from './session-queue-turn'
import { refuseBeforeResponse } from './topic-held-send'

import type { QueueableChat } from './session-queue-turn'
import type { ResumeParams } from './types'
import type { PendingUserMessage } from '@/lib/agent/pending-messages'
import type { AppClick } from '@/mexerica/berga/autonomy-read-click'

/**
 * Whether the runtime can take work. It answers from the person's computer, a round trip away, so
 * the route may ask while it checks the rest of the request.
 */
export async function askRuntime(sessionId: string, conversation: QueueableChat['conversation']) {
  await prewarmSettled(sessionId)

  return conversation?.claudeCodePreview ? conversationExecutionState(conversation) : undefined
}

/** Queue an accepted user send or attach an explicit continuation to its existing run. */
export async function admitChatPost(
  resumeParams: ResumeParams & Omit<QueueableChat, 'snapshot'>,
  appClick: AppClick | undefined,
  fromAgent: boolean,
  directOnly = false,
  asked?: ReturnType<typeof askRuntime>,
  keepAdopting?: () => void,
) {
  const {
    body,
    conversation: conversationForResume,
    readOnlyResume,
    runOwnerUserId,
    streamId,
    sessionId: id,
  } = resumeParams

  let releaseAgentRunClaim: (() => void) | null = null
  let queuedItem: PendingUserMessage | undefined

  // The runtime says whether it can take work; every executing turn also holds the session claim.
  const runtimeSnapshot = await (asked ?? askRuntime(id, conversationForResume))

  if (directOnly) {
    await refuseBeforeResponse(body, conversationForResume)
    await admitRuntimeChat(runtimeSnapshot, {
      attached: conversationForResume?.claudeCodePreview ? conversationForResume : undefined,
      replying: false,
      read: conversationExecutionState,
    })
    releaseAgentRunClaim = await claimAgentRunForSession(runOwnerUserId, id)
    if (!releaseAgentRunClaim) throw refusal('The agent cannot accept a message yet')
    await keepTopicPick(conversationForResume, releaseAgentRunClaim)

    return { releaseAgentRunClaim, queuedItem }
  }

  if (!readOnlyResume) {
    // Queue unavailable runtimes, matching queued-turn.ts ready.
    const previewWait =
      runtimeSnapshot?.state === 'disconnected' && !body.resumeReason
        ? null
        : await resolvePreviewWaitFromChat({
            ...resumeParams,
            appClick,
            snapshot: runtimeSnapshot,
            fromAgent,
          })

    if (previewWait) {
      const adopted = await awaitAdoptedPreviewRun(runOwnerUserId, id, streamId)
      // The turn may have written here before the app attached, a second card included.
      const attached = adopted
        ? handleExistingRun(adopted, { ...resumeParams, body: { ...body, resume: true } })
        : null

      if (!attached) keepAdopting?.()

      return attached ?? (await resumeFromRedisOrThrow(resumeParams))
    }
    // Mexerica (MEP-1539): before the queue and the claim, so a refused send is never stored.
    await refuseBeforeResponse(body, conversationForResume)
    const queue = await admitQueueableChat({ ...resumeParams, snapshot: runtimeSnapshot })

    if (queue?.mode === 'queued') return queuedChatReply(body, { status: 'queued', streamId })
    if (queue) [releaseAgentRunClaim, queuedItem] = [queue.release, queue.item]
    else {
      // A continuation or a reply belongs to a turn already running: the runtime admits it.
      await admitRuntimeChat(runtimeSnapshot, {
        attached: conversationForResume?.claudeCodePreview ? conversationForResume : undefined,
        replying: Boolean(body.resumeReason),
        read: conversationExecutionState,
      })
      // Every path that starts execution and writes activeTurnKey (including continueAfterInterruption)
      // must acquire the owner's session reservation so it cannot race an in-flight handoff confirm.
      releaseAgentRunClaim = await claimAgentRunForSession(runOwnerUserId, id)
      if (!releaseAgentRunClaim) throw refusal('The agent cannot accept a message yet')
    }
  }
  await keepTopicPick(conversationForResume, releaseAgentRunClaim)

  return { releaseAgentRunClaim, queuedItem }
}

/** Mexerica (MEP-1539): a topic's model changed since this send read it lets the claim go. */
async function keepTopicPick(
  conversation: Parameters<typeof assertTopicPickCurrent>[0],
  release: (() => void) | null,
) {
  await assertTopicPickCurrent(conversation).catch((error: unknown) => {
    release?.()
    throw error
  })
}
