// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { getReadableConversation } from '@/lib/agent/db'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { liveChannels } from '@/lib/agent/live-channels'
import { activeRunForSession, agentRuns } from '@/lib/agent/run-admission'
import { readAgentRunFrames } from '@/lib/agent/run-store'

import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'

/** How many of the Bot session's last messages hold the latest turn and what opened it. */
export const TAIL = 12
/** How many frames of a run are read: a run with more may have begun outside what was read. */
export const FRAMES = 2_000

export type ChatRef = Pick<
  AgentConversation,
  | 'sessionId'
  | 'userId'
  | 'teamId'
  | 'kind'
  | 'group'
  | 'external'
  | 'externalBotDirectLink'
  | 'externalBotPrivateRoom'
  | 'agentSessionIds'
  | 'participantIds'
>
export type BotRef = Pick<AgentConversation, 'sessionId' | 'userId' | 'teamId'>
export type Run = { streamId: string; actorUserId?: string | null; channelIds?: string[] }

/** Everything the projection reads, so a test can stand in for the stores. */
export type BotChatPlanSource = {
  chat: (sessionId: string, userId: string, teamId: string) => Promise<ChatRef | null>
  bot: (sessionId: string, userId: string, teamId: string) => Promise<BotRef | null>
  tail: (sessionId: string, userId: string) => Promise<AgentMessage[]>
  post: (channelId: string, userId: string, messageId: string) => Promise<AgentMessage | null>
  run: (userId: string, sessionId: string) => Promise<Run | null>
  runChannels: (userId: string, run: Run) => Promise<string[] | null>
  /** The frames of this one run, never of whichever run the session has by then. */
  frames: (userId: string, sessionId: string, streamId: string) => Promise<string[] | null>
}

async function runFrames(userId: string, sessionId: string, streamId: string) {
  for (const run of agentRuns.values())
    if (run.streamId === streamId && run.userId === userId && run.sessionId === sessionId)
      return run.done ? null : run.frames.slice(-FRAMES)

  return (await readAgentRunFrames(userId, streamId, FRAMES))?.frames ?? null
}

export const botChatPlanSource: BotChatPlanSource = {
  chat: getReadableConversation,
  bot: (sessionId, userId, teamId) =>
    agentConversations().findOne(
      { sessionId, userId, teamId, kind: { $exists: false } },
      { projection: { sessionId: 1, userId: 1, teamId: 1 } },
    ),
  tail: async (sessionId, userId) =>
    (
      await agentMessages().find({ sessionId, userId }).sort({ index: -1 }).limit(TAIL).toArray()
    ).reverse(),
  post: (channelId, userId, messageId) =>
    agentMessages().findOne({ sessionId: channelId, userId, messageId }),
  run: (userId, sessionId) => activeRunForSession(userId, sessionId),
  runChannels: (userId, run) => liveChannels(userId, run as { streamId: string }),
  frames: runFrames,
}
