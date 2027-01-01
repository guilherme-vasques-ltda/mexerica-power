// MEP-1018: what a move to another machine keeps. Only the history moves (see
// conversation-runtime-move.ts); here, whether the conversation's project folder exists on the
// destination, so it goes along, and that machine's RAM against its limit, for the dialog. The
// refusal itself is in moveConversationRuntime, which every move goes through. Nothing about the
// destination is read before the conversation's owner is shown to have use of it.
import { posix, win32 } from 'node:path'

import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { readLocalFile } from '@/lib/claude-code-preview/runtime-file'
import { requireRuntimeInstance } from '@/lib/claude-code-preview/runtime-catalog'
import { AppError } from '@/lib/errors'

import { machineMemoryState } from '../machine-memory/admission'
import { homeFolder } from '../projects/schema'
import { mongoProjectStore } from '../projects/store'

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
  projectFolder?: (teamId: string, projectId: string) => Promise<string | undefined>
}

type Moving = Pick<AgentConversation, 'workspace' | 'teamId' | 'userId' | 'mexericaProjectId'>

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

export function sameComputer(runtimeId: string, targetId: string) {
  if (runtimeId === targetId) return true
  const from = parseLocalRuntimeId(runtimeId)
  const to = parseLocalRuntimeId(targetId)

  return Boolean(from && to && from.userId === to.userId && from.deviceId === to.deviceId)
}

/**
 * A project conversation's folder path is never shown before a move nor sent to another computer
 * (MEP-1314): that computer resolves its own folder for the project.
 */
export async function destinationFolder(
  conversation: Pick<AgentConversation, 'workspace' | 'teamId' | 'mexericaProjectId'>,
  targetId: string,
  actorId: string,
  deps: DestinationDeps = {},
): Promise<DestinationFolder | null> {
  const workspace = conversation.workspace

  if (workspace?.kind !== 'folder' || conversation.mexericaProjectId) return null
  const { path } = workspace
  const to = parseLocalRuntimeId(targetId)

  if (sameComputer(workspace.runtimeId, targetId)) return { path, status: 'same' }
  if (!to || !conversation.teamId) return { path, status: 'unknown' }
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
  if (conversation.mexericaProjectId)
    return projectWorkspace(conversation, conversation.mexericaProjectId, targetId, actorId, deps)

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

/** As the apps know it, e.g. `Mexerica/loja`: a computer refuses any other form. */
const projectFolderName = async (teamId: string, projectId: string) => {
  const project = await mongoProjectStore.get(teamId, projectId)

  return project ? homeFolder(project.folder) : undefined
}

/**
 * The folder a project conversation works in on the destination: the same one on the same
 * computer; elsewhere, the one that computer resolves for the project, asked by project and never
 * by path. Without an answer, no folder goes along and the conversation uses its default there.
 */
async function projectWorkspace(
  conversation: Moving,
  projectId: string,
  targetId: string,
  actorId: string,
  deps: DestinationDeps,
): Promise<NonNullable<AgentConversation['workspace']> | undefined> {
  const workspace = conversation.workspace

  if (workspace?.kind !== 'folder') return undefined
  if (sameComputer(workspace.runtimeId, targetId)) return { ...workspace, runtimeId: targetId }
  const to = parseLocalRuntimeId(targetId)
  const teamId = conversation.teamId

  if (!to || !teamId) return undefined
  if (!(await (deps.supports ?? supportsFolderCheck)(to.userId, to.deviceId).catch(() => false)))
    return undefined
  const folder = await (deps.projectFolder ?? projectFolderName)(teamId, projectId).catch(
    () => undefined,
  )

  if (!folder) return undefined
  const ask: Ask =
    deps.ask ??
    ((runtimeId, input) => readLocalFile(teamId, actorId, runtimeId, input, FOLDER_TIMEOUT_MS))
  const answer = await ask(
    targetId,
    JSON.stringify({ action: 'projectFolder', teamId, projectId, folder }),
  ).catch(() => null)
  const path = projectFolderAnswer(answer)

  return path ? { kind: 'folder', path, runtimeId: targetId } : undefined
}

function projectFolderAnswer(answer: string | null): string | undefined {
  try {
    const parsed = JSON.parse(answer ?? '') as { project?: unknown; path?: unknown }

    return parsed.project === true &&
      typeof parsed.path === 'string' &&
      parsed.path.length <= 4096 &&
      !parsed.path.includes('\0') &&
      (posix.isAbsolute(parsed.path) || win32.isAbsolute(parsed.path))
      ? parsed.path
      : undefined
  } catch {
    return undefined
  }
}
