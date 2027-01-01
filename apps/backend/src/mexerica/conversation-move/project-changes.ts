// MEP-3035: metadata for changes in the project folder the conversation is authorized to use.
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { readLocalFile } from '@/lib/claude-code-preview/runtime-file'
import { AppError } from '@/lib/errors'
import { homeFolder } from '@/mexerica/projects/schema'
import { mongoProjectStore } from '@/mexerica/projects/store'

import { isSafeConversationRelativePath } from './files-manifest'

import type { AgentConversation } from '@/lib/agent/db'

export type ProjectChangeFile = {
  path: string
  status: 'added' | 'modified' | 'deleted' | 'renamed'
  size: number
  sha256?: string
}

export type ProjectChangesPreview =
  | { files: ProjectChangeFile[]; bytes: number; skipped: number }
  | { unavailable: 'unsupported' | 'offline' }

/** Ask the source computer by project identity; its local account chooses the linked folder. */
export async function previewProjectChanges(
  conversation: Pick<AgentConversation, 'teamId' | 'runtimeId' | 'workspace' | 'mexericaProjectId'>,
  actorId: string,
): Promise<ProjectChangesPreview | undefined> {
  const { teamId, mexericaProjectId, workspace } = conversation
  const runtimeId = workspace?.kind === 'folder' ? workspace.runtimeId : conversation.runtimeId

  if (!mexericaProjectId || !teamId || !runtimeId || workspace?.kind !== 'folder') return undefined
  if (!parseLocalRuntimeId(runtimeId)) return { unavailable: 'unsupported' }
  const project = await mongoProjectStore.get(teamId, mexericaProjectId)

  if (!project) return { unavailable: 'unsupported' }
  try {
    const raw = await readLocalFile(
      teamId,
      actorId,
      runtimeId,
      JSON.stringify({
        action: 'projectChanges',
        teamId,
        projectId: mexericaProjectId,
        folder: homeFolder(project.folder),
      }),
      10_000,
    )
    const result = JSON.parse(raw) as Record<string, unknown>
    if (!Array.isArray(result.files) || !Number.isSafeInteger(result.bytes) || !Number.isSafeInteger(result.skipped))
      return { unavailable: 'offline' }
    const files = result.files.flatMap((entry): ProjectChangeFile[] => {
      if (!entry || typeof entry !== 'object') return []
      const file = entry as Record<string, unknown>
      if (
        !isSafeConversationRelativePath(file.path) ||
        !['added', 'modified', 'deleted', 'renamed'].includes(String(file.status)) ||
        !Number.isSafeInteger(file.size) ||
        (file.size as number) < 0 ||
        (file.sha256 !== undefined && (typeof file.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(file.sha256)))
      )
        return []
      return [{ path: file.path, status: file.status as ProjectChangeFile['status'], size: file.size as number, ...(typeof file.sha256 === 'string' ? { sha256: file.sha256 } : {}) }]
    })

    if (files.length !== result.files.length) return { unavailable: 'offline' }

    return { files, bytes: result.bytes as number, skipped: result.skipped as number }
  } catch (error) {
    if (error instanceof AppError && error.code === 'conversation_files_unsupported')
      return { unavailable: 'unsupported' }
    return { unavailable: 'offline' }
  }
}
