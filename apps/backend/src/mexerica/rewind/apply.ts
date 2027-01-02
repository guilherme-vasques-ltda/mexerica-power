import { agentConversations, liveAttachment } from '@/lib/agent/db/shared'
import { updateConversationSettings } from '@/lib/agent/db/settings-history'
import { storedPick } from '@/lib/claude-code-preview/session-config-options'
import { AppError } from '@/lib/errors'

import { scopeOf } from './messages'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { ClientSession } from 'mongodb'
import type { Rewindable } from './rules'
import type { AsideState, RewindMark } from './store'

export const changed = () =>
  new AppError(409, 'rewind_changed', 'The conversation changed. Reload it and try again.')

/**
 * The conversation starts its next turn like one just moved: no agent session anywhere, so the
 * next prompt opens one from the stored transcript. The model settings carry over.
 */
export async function applyToConversation(
  current: Rewindable,
  args: {
    count: number
    /** The cuts to list; absent for a Bot, whose chat lists them. */
    marks?: RewindMark[]
    out: AsideState
    back: AsideState
    set?: Partial<AgentConversation>
  },
  session: ClientSession,
) {
  const attachment = liveAttachment(current)
  const pick = attachment ? storedPick(attachment, current.agentRuntime) : {}
  const cleared = Object.keys(args.out).filter((field) => !(field in args.back))
  const now = new Date()
  const result = await updateConversationSettings(
    {
      sessionId: current.sessionId,
      userId: current.userId,
      teamId: current.teamId,
      mexericaRewoundAt: current.mexericaRewoundAt ?? { $exists: false },
      'inputRequests.status': { $ne: 'open' },
    },
    {
      $set: {
        ...args.back,
        ...(Object.keys(pick).length > 0 ? { initialSessionConfig: pick } : {}),
        ...(args.marks ? { mexericaRewinds: args.marks } : {}),
        ...args.set,
        mexericaRewoundAt: now,
        messageCount: args.count,
        transcriptUpdatedAt: now,
        transcriptWrittenAt: now,
      },
      $unset: {
        ...Object.fromEntries(cleared.map((field) => [field, ''])),
        claudeCodePreview: '',
        forgottenFailure: '',
        claudeCodePreviewContext: '',
        claudeCodePreviewRetractedAt: '',
        claudeCodePreviewWorkLost: '',
        instructionsDigest: '',
        pendingUnsignedSteers: '',
      },
    },
    { actorId: current.userId, via: 'session_lost' },
    session,
  )

  if (!result.matchedCount) throw changed()
}

/** Lists the cuts in the chat, which has no agent session of its own, and moves its Bot's place back. */
export async function applyToChat(
  chat: Rewindable,
  bot: Rewindable,
  args: { count: number; marks: RewindMark[]; readIndex?: number },
  session: ClientSession,
) {
  const now = new Date()
  const result = await agentConversations().updateOne(
    { ...scopeOf(chat), mexericaRewoundAt: chat.mexericaRewoundAt ?? { $exists: false } },
    {
      $set: {
        mexericaRewinds: args.marks,
        mexericaRewoundAt: now,
        messageCount: args.count,
        transcriptUpdatedAt: now,
        transcriptWrittenAt: now,
        ...(args.readIndex === undefined
          ? {}
          : { [`agentReadIndex.${bot.sessionId}`]: args.readIndex }),
      },
      // Counted by position, which the next post takes again.
      $unset: { [`agentReminders.${bot.sessionId}`]: '' },
    },
    { session },
  )

  if (!result.matchedCount) throw changed()
}
