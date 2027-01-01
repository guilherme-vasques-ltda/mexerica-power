// A project's own Bot in its project's folder (MEP-2839), as a reserved Bot taking a folder on the same
// computer sees it. Only the computer knows which folder that is, so the reserved one waits whatever
// its own is.
import { agentConversations } from '@/lib/agent/db/shared'
import { activeRunForSession } from '@/lib/agent/run-admission'

import { workIn } from '../box-idle/work'

import type { AgentConversation } from '@/lib/agent/db/shared'

/** How long the word a message takes to the computer stays good. */
export const GRANT_MS = 10_000

/** Given and not sent yet, or with the turn that got it, or what it left behind, still running. */
async function inUse(bot: AgentConversation, now = Date.now()) {
  const running = bot.claudeCodePreviewContext?.activeTurnKey

  if (!bot.projectFolder) return false
  // A later message that came without the folder took it back from the Agent, not from what it left running.
  const taken = running && running !== bot.projectFolder.turnKey

  if (!taken && now - bot.projectFolder.at.getTime() < GRANT_MS) return true
  if (!taken && (await activeRunForSession(bot.userId, bot.sessionId))) return true
  const { conversationExecutionState } =
    await import('@/lib/claude-code-preview/session-execution-state')
  const state = await conversationExecutionState(bot)

  const left = taken ? { ...state, state: 'idle', requests: [] } : state

  return state.state !== 'disconnected' && workIn({ sessions: [left] }) !== undefined
}

/** Whether one is at work there, on a computer `here` tells. */
export async function projectFolderTaken(teamId: string, here: (runtimeId: string) => boolean) {
  const given = await agentConversations()
    .find({ teamId, projectFolder: { $exists: true } })
    .toArray()
  const nearby = given.filter((bot) => bot.projectFolder && here(bot.projectFolder.runtimeId))

  return (await Promise.all(nearby.map((bot) => inUse(bot)))).some(Boolean)
}
