// MEP-1018: what a move to another machine keeps. Only the history moves (see
// conversation-runtime-move.ts); here, whether the conversation's project folder exists on the
// destination, so it goes along, and that machine's RAM against its limit, for the dialog. The
// refusal itself is in moveConversationRuntime, which every move goes through. Nothing about the
// destination is read before the conversation's owner is shown to have use of it.
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { readLocalFile } from '@/lib/claude-code-preview/runtime-file'
import { requireRuntimeInstance } from '@/lib/claude-code-preview/runtime-catalog'
import { AppError } from '@/lib/errors'

import { machineMemoryState } from '../machine-memory/admission'

import type { MachineMemoryState } from '../machine-memory/admission'
import type { AgentConversation } from '@/lib/agent/db'

/** `same`: the same computer. `found`/`missing`: that computer answered. `unknown`: it could not. */
export type FolderStatus = 'same' | 'found' | 'missing' | 'unknown'
export type DestinationFolder = { path: string; status: FolderStatus }
export type MoveDestination = {
  memory: MachineMemoryState | null
  folder: DestinationFolder | null
}

type Ask = (runtimeId: string, input: string) => Promise<string>
type Supports = (userId: string, deviceId: string) => Promise<boolean>

export type DestinationDeps = {
  ask?: Ask
  supports?: Supports
  memory?: typeof machineMemoryState
  requireTarget?: (teamId: string, runtimeId: string, userId: string) => Promise<unknown>
}

type Moving = Pick<AgentConversation, 'workspace' | 'teamId' | 'userId'>

/** Only the conversation's owner moves it, and only onto an agent they may use. */
export async function authorizeDestination(
  conversation: Moving,
  targetId: string,
  actorId: string,
  deps: DestinationDeps = {},
): Promise<void> {
  if (!conversation.teamId || conversation.userId !== actorId)
    throw new AppError(403, 'conversation_read_only', 'Only the conversation owner can move it.')
  await (deps.requireTarget ?? requireRuntimeInstance)(conversation.teamId, targetId, actorId)
}

const FOLDER_TIMEOUT_MS = 5_000

const supportsFolderCheck: Supports = async (userId, deviceId) =>
  Boolean((await runtimePresenceStore().get(userId, deviceId))?.status?.folderCheck)

export async function destinationFolder(
  conversation: Pick<AgentConversation, 'workspace' | 'teamId'>,
  targetId: string,
  actorId: string,
  deps: DestinationDeps = {},
): Promise<DestinationFolder | null> {
  const workspace = conversation.workspace

  if (workspace?.kind !== 'folder') return null
  const { path } = workspace
  const from = parseLocalRuntimeId(workspace.runtimeId)
  const to = parseLocalRuntimeId(targetId)

  if (workspace.runtimeId === targetId) return { path, status: 'same' }
  if (!to || !conversation.teamId) return { path, status: 'unknown' }
  if (from && from.userId === to.userId && from.deviceId === to.deviceId)
    return { path, status: 'same' }
  const supports = deps.supports ?? supportsFolderCheck

  if (!(await supports(to.userId, to.deviceId).catch(() => false)))
    return { path, status: 'unknown' }
  const teamId = conversation.teamId
  const ask: Ask =
    deps.ask ??
    ((runtimeId, input) => readLocalFile(teamId, actorId, runtimeId, input, FOLDER_TIMEOUT_MS))
  const answer = await ask(targetId, JSON.stringify({ action: 'folder', path })).catch(() => null)

  return { path, status: folderAnswer(answer) }
}

function folderAnswer(answer: string | null): FolderStatus {
  try {
    const parsed = JSON.parse(answer ?? '') as { exists?: unknown }

    return parsed.exists === true ? 'found' : parsed.exists === false ? 'missing' : 'unknown'
  } catch {
    return 'unknown'
  }
}

export async function moveDestination(
  conversation: Moving,
  targetId: string,
  actorId: string,
  deps: DestinationDeps = {},
): Promise<MoveDestination> {
  await authorizeDestination(conversation, targetId, actorId, deps)
  const [memory, folder] = await Promise.all([
    (deps.memory ?? machineMemoryState)(targetId),
    destinationFolder(conversation, targetId, actorId, deps),
  ])

  return { memory, folder }
}

/** The project folder the moved conversation keeps, once the move is authorized. */
export async function movedWorkspace(
  conversation: Moving,
  targetId: string,
  actorId: string,
  deps: DestinationDeps = {},
): Promise<NonNullable<AgentConversation['workspace']> | undefined> {
  await authorizeDestination(conversation, targetId, actorId, deps)

  return carriedWorkspace(
    conversation,
    await destinationFolder(conversation, targetId, actorId, deps),
    targetId,
  )
}

/** The folder setting the moved conversation keeps: only one the destination has. */
export function carriedWorkspace(
  conversation: Pick<AgentConversation, 'workspace'>,
  folder: DestinationFolder | null,
  targetId: string,
): NonNullable<AgentConversation['workspace']> | undefined {
  const workspace = conversation.workspace

  if (!workspace || !folder || folder.path !== workspace.path) return undefined
  if (folder.status !== 'same' && folder.status !== 'found') return undefined

  return { ...workspace, runtimeId: targetId }
}
