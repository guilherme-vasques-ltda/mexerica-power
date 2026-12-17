// MEP-1018: what a move to another machine keeps. Only the history moves (see
// conversation-runtime-move.ts); here, whether the conversation's project folder exists on the
// destination, so it goes along, and whether that machine is above its RAM limit, so the move
// is refused before it starts nothing there.
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { readLocalFile } from '@/lib/claude-code-preview/runtime-file'

import { assertMachineMemoryRoom, machineMemoryState } from '../machine-memory/admission'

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
  conversation: Pick<AgentConversation, 'workspace' | 'teamId'>,
  targetId: string,
  actorId: string,
  deps: DestinationDeps = {},
): Promise<MoveDestination> {
  const [memory, folder] = await Promise.all([
    (deps.memory ?? machineMemoryState)(targetId),
    destinationFolder(conversation, targetId, actorId, deps),
  ])

  return { memory, folder }
}

/** A move starts the conversation over on the destination, so its RAM limit applies there. */
export const assertDestinationRoom = (targetId: string) => assertMachineMemoryRoom(targetId)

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
