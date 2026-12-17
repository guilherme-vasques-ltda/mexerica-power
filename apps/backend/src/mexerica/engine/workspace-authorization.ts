import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { getSessionBypass } from '@/lib/agent/auto-mode/store'
import { isLiveBotOf } from '@/lib/agent/db/read-state'
import { agentConversations } from '@/lib/agent/db/shared'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { getAgentDevice } from '@/lib/agent/devices/store'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { listOwnLocalRuntimes } from '@/lib/claude-code-preview/local-runtime-catalog'
import { AppError } from '@/lib/errors'
import { isBerga } from '@/mexerica/berga/marker'

import { requireLiveTarget, unavailable } from './choice'
import { ENGINE } from './report'
import { workspaceOffer } from './workspace-offer'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { AuthVariables } from '@/middleware/auth'
import type { PreviewChatTurnArgs } from '@/routes/agent/chat-preview-run'
import type { Filter } from 'mongodb'

type Binding = {
  screen?: boolean
  userId: string
  teamId: string
  sessionId: string
  runtimeId: string
}
type Selection = { folder: string | null; version: 1 | 2 | 3 | 4 | 5 }

export function signedInApp(auth: AuthVariables) {
  return Boolean(
    auth.sessionId && !auth.cliToken && !auth.agentRun && !auth.previewConversationOwnerUserId,
  )
}

export function workspaceStamp(revision: string, nonce: string) {
  return `${revision}:${nonce}`
}

export function workspaceBot(bot: AgentConversation | null, binding: Binding) {
  return (
    isLiveBotOf(bot, binding.userId, binding.teamId) &&
    bot.sessionId === binding.sessionId &&
    bot.agentRuntime === ENGINE &&
    bot.runtimeId === binding.runtimeId &&
    !bot.workspace &&
    !isBerga(bot)
  )
}

async function requireDesktop({ userId, teamId, runtimeId, screen }: Binding) {
  const ref = parseLocalRuntimeId(runtimeId)

  if (ref?.provider !== ENGINE || ref.userId !== userId) throw unavailable()
  const [device, runtimes] = await Promise.all([
    getAgentDevice(userId, ref.deviceId),
    listOwnLocalRuntimes(teamId, userId),
  ])
  const target = runtimes.find((candidate) => candidate.id === runtimeId)

  if (
    !device ||
    (screen && (!config.agent.engineScreenTest || device.platform !== 'darwin')) ||
    (device.platform !== 'linux' &&
      !(device.platform === 'darwin' && config.agent.engineMacWorkspaceTest)) ||
    device.box ||
    device.credentialHash ||
    !target
  )
    throw unavailable()
  const { engine } = requireLiveTarget(target, userId)

  if (
    engine?.origin !== 'embedded' ||
    !engine.kind ||
    !engine.model ||
    engine.vps ||
    engine.box ||
    engine.profileMissing
  )
    throw unavailable()
}

export async function workspaceAvailable(binding: Binding) {
  if (!config.agent.engineWorkspaceTest) return false

  return Promise.all([requireDesktop(binding), getSessionBypass(binding.sessionId, binding.userId)])
    .then(([, bypass]) => !bypass)
    .catch(() => false)
}

export async function workspaceForTurn(
  args: PreviewChatTurnArgs,
  conversation: AgentConversation | null,
  turn: string,
) {
  const { userId, teamId, sessionId, endpoint } = args
  const selection = conversation?.mexericaEngineWorkspace
  const active = conversation?.claudeCodePreviewContext
  const last = args.messages.at(-1)
  const metadata = parseMessageMetadata(last?.metadata)
  const runtimeId = endpoint.runtimeId

  if (
    !selection ||
    (selection.version === 5 && !config.agent.engineScreenTest) ||
    (selection.version === 4 && !config.agent.engineResourcesTest) ||
    (selection.version === 3 && !config.agent.engineTerminalTest) ||
    !runtimeId ||
    selection.runtimeId !== runtimeId ||
    endpoint.provider !== ENGINE ||
    args.signedIn !== true ||
    args.humanTurn !== true ||
    args.privateAppTurn !== true ||
    args.actorUserId !== userId ||
    args.origin !== 'user' ||
    args.resume ||
    args.scheduledTriggerId ||
    args.channelTurn ||
    args.slackThread ||
    (args.queued && !args.direct) ||
    last?.role !== 'user' ||
    metadata?.source !== 'nuphos' ||
    metadata.unattested ||
    metadata.sender.type !== 'user' ||
    metadata.sender.id !== userId ||
    active?.activeTurnKey !== turn ||
    active.activeTurnOrigin !== 'user' ||
    active.ownerRequestId !== last.id ||
    !active.engineWorkspaceNonce
  )
    return undefined
  const binding = { userId, teamId, sessionId, runtimeId, screen: selection.version === 5 }

  if (!workspaceBot(conversation, binding) || !(await workspaceAvailable(binding))) return undefined

  const catalog =
    selection.version === 4
      ? await import('./resource-access').then(({ resourceCatalog }) =>
          resourceCatalog(
            {
              userId,
              teamId,
              sessionId,
              turnKey: turn,
              turnOrigin: 'user',
              agentRuntime: ENGINE,
              conversationOwnerUserId: userId,
              ownerRequestId: last.id,
              locale: args.locale ?? 'en',
            },
            AbortSignal.timeout(15000),
          ),
        )
      : undefined

  if (catalog && catalog.connectorDigest !== selection.connectorDigest) throw unavailable()

  return {
    workspace: workspaceOffer(
      { userId, teamId, sessionId, turn, runtime: runtimeId, folder: selection.folder },
      selection.version,
      catalog?.hash,
    ),
    workspaceStamp: workspaceStamp(selection.revision, active.engineWorkspaceNonce),
  }
}

export async function saveWorkspace(binding: Binding, selection: Selection) {
  const filter: Filter<AgentConversation> = {
    ...binding,
    kind: { $ne: 'channel' },
    archivedAt: { $exists: false },
    agentRuntime: ENGINE,
    workspace: { $exists: false },
  }
  const bot = await agentConversations().findOne(filter)

  if (!bot || typeof bot.avatar !== 'string' || !workspaceBot(bot, binding))
    throw new AppError(404, 'not_found', 'Bot not found.')
  const { folder, version } = selection

  if (folder && version === 4 && !config.agent.engineResourcesTest) throw unavailable()
  if (folder && version === 3 && !config.agent.engineTerminalTest) throw unavailable()

  const revoking = folder === null && bot.mexericaEngineWorkspace?.runtimeId === binding.runtimeId

  if (!revoking && !(await workspaceAvailable({ ...binding, screen: version === 5 })))
    throw unavailable()
  const connectorDigest =
    folder && version === 4
      ? await import('./resource-mcp').then(async (mcp) => {
          const tools = await mcp.resourceMcpList(
            { ...binding, locale: 'en', conversationOwnerUserId: binding.userId },
            AbortSignal.timeout(8000),
          )

          return mcp.connectorDigest(tools)
        })
      : undefined
  const result = await agentConversations().updateOne(
    { ...filter, avatar: bot.avatar, settingsRevision: bot.settingsRevision ?? { $exists: false } },
    folder === null
      ? { $unset: { mexericaEngineWorkspace: '' } }
      : {
          $set: {
            mexericaEngineWorkspace: {
              runtimeId: binding.runtimeId,
              folder,
              version,
              ...(connectorDigest && { connectorDigest }),
              revision: randomUUID(),
            },
          },
        },
  )

  if (!result.matchedCount) throw unavailable()

  return selection
}
