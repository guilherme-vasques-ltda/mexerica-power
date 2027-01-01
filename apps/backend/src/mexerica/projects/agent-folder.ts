// The project's folder for the project's own Bot (MEP-2839). Its session runs in a folder of its own,
// so for each message its person types the server tells their app, for ten seconds, that this
// conversation may work in the project's folder. The app finds the folder: no path of it comes here.
import { agentConversations } from '@/lib/agent/db/shared'
import { generalAccessOf } from '@/lib/agent/db/access'
import { getAgentDevice } from '@/lib/agent/devices/store'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { liveChannels } from '@/lib/agent/live-channels'
import { activeRunForSession } from '@/lib/agent/run-admission'
import { isDirectTaskTurn } from '@/lib/claude-code-preview/private-task'
import { logError } from '@/lib/observability'

import { workIn } from '../box-idle/work'
import { externalLinks, internal } from '../internal-audience'
import { reservedRootOf } from '../reserved-bots/boundary'
import { reservedFoldersOn } from '../reserved-bots/folders'
import { voiceOriginOf } from '../voice/relay/voice-mark'

import { homeFolder } from './schema'
import { mongoProjectStore } from './store'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { PreviewChatTurnArgs } from '@/routes/agent/chat-preview-run'

const GRANT_MS = 10_000

type Turn = {
  userId: string
  teamId: string
  sessionId: string
  turnKey: string
  streamId: string
  runtimeId: string
}

export type ProjectFolderGrant = Pick<Turn, 'userId' | 'teamId' | 'sessionId'> & {
  projectId: string
  /** Under the home folder, for a project whose person picked none: `Mexerica/loja`. */
  folder: string
  /** Where the reserved Bots of this computer work: the project's folder must touch none. */
  apart: string[]
  expiresAt: number
}

/** The computer is its person's alone, and its app knows what to do with the grant. */
async function ownComputer({ userId, runtimeId }: Turn): Promise<boolean> {
  const local = parseLocalRuntimeId(runtimeId)

  if (local?.userId !== userId) return false
  const [device, presence] = await Promise.all([
    getAgentDevice(userId, local.deviceId),
    runtimePresenceStore().get(userId, local.deviceId),
  ])

  return (
    device !== null &&
    !device.box &&
    !device.access?.length &&
    !device.revoking?.length &&
    presence?.status?.projectBotFolder === true
  )
}

async function aloneWith(turn: Turn, bot: AgentConversation): Promise<boolean> {
  const run = await activeRunForSession(turn.userId, turn.sessionId)

  if (run?.streamId !== turn.streamId || run.actorUserId !== turn.userId) return false
  const [channels, links] = await Promise.all([
    liveChannels(turn.userId, run),
    externalLinks([turn.sessionId]),
  ])

  return (
    channels?.length === 0 &&
    internal(bot, turn.teamId, links) &&
    generalAccessOf(bot) === 'none' &&
    !bot.participantIds?.length &&
    !bot.originChannelIds?.length
  )
}

const mine = ({ sessionId, teamId, turnKey }: Turn) => ({
  sessionId,
  teamId,
  'claudeCodePreviewContext.activeTurnKey': turnKey,
})

async function grantFor(turn: Turn): Promise<ProjectFolderGrant | undefined> {
  const { userId, teamId, sessionId, turnKey, runtimeId } = turn

  if (!(await ownComputer(turn))) return
  // On record before the reserved folders are read: of this and a reserved Bot taking a folder at the
  // same time, the second to write sees the first.
  const bot = await agentConversations().findOneAndUpdate(
    {
      ...mine(turn),
      userId,
      runtimeId,
      projectBotOf: { $exists: true },
      'claudeCodePreviewContext.ownerRequestId': { $exists: true },
      'claudeCodePreviewContext.unsignedText': { $ne: true },
      'pendingUnsignedSteers.turnKey': { $ne: turnKey },
    },
    { $set: { projectFolder: { runtimeId, turnKey, at: new Date() } } },
  )
  const projectId = bot?.projectBotOf

  if (!bot || !projectId) return
  const [project, root, alone] = await Promise.all([
    mongoProjectStore.get(teamId, projectId),
    reservedRootOf(sessionId),
    aloneWith(turn, bot),
  ])

  if (project?.visibility !== 'private' || project.createdBy !== userId || root || !alone) return

  return {
    userId,
    teamId,
    sessionId,
    projectId,
    folder: homeFolder(project.folder),
    apart: await reservedFoldersOn(teamId, runtimeId),
    expiresAt: Date.now() + GRANT_MS,
  }
}

/** Asked as the message is about to be sent. Whatever cannot be told leaves the Bot without the folder. */
export function projectFolderForTurn(args: PreviewChatTurnArgs, turnKey: string, carried: number) {
  const { userId, teamId, sessionId, endpoint } = args
  const { runtimeId } = endpoint
  const { streamId } = args.run

  if (
    endpoint.local?.userId !== userId ||
    !runtimeId ||
    !streamId ||
    !isDirectTaskTurn(args, carried) ||
    voiceOriginOf(args.messages.at(-1)?.metadata)
  )
    return
  const turn = { userId, teamId, sessionId, turnKey, streamId, runtimeId }

  return async (): Promise<ProjectFolderGrant | undefined> => {
    const grant = await grantFor(turn).catch((error: unknown) => {
      logError('mexerica.projects.bot_folder_failed', error, { session_id: sessionId }, 'warn')
    })

    if (!grant)
      await agentConversations().updateOne(
        { ...mine(turn), 'projectFolder.turnKey': turnKey },
        { $unset: { projectFolder: '' } },
      )

    return grant ?? undefined
  }
}

/** Given and not sent yet, or with the turn that got it, or what it left behind, still running. */
export async function projectFolderInUse(bot: AgentConversation, now = Date.now()) {
  const running = bot.claudeCodePreviewContext?.activeTurnKey

  // A later message that came without the folder took it back.
  if (!bot.projectFolder || (running && running !== bot.projectFolder.turnKey)) return false
  if (now - bot.projectFolder.at.getTime() < GRANT_MS) return true
  if (await activeRunForSession(bot.userId, bot.sessionId)) return true
  const { conversationExecutionState } =
    await import('@/lib/claude-code-preview/session-execution-state')
  const state = await conversationExecutionState(bot)

  return state.state !== 'disconnected' && workIn({ sessions: [state] }) !== undefined
}
