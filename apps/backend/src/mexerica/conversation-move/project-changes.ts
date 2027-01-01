// MEP-3035: metadata for changes in the project folder the conversation is authorized to use.
import { Buffer } from 'node:buffer'
import { createHash, randomUUID } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { isSafeConversationRelativePath } from './files-manifest'

import type { AgentConversation } from '@/lib/agent/db'

import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { importProjectPackageFile, readLocalFile } from '@/lib/claude-code-preview/runtime-file'
import { AppError } from '@/lib/errors'
import { createTransfer, finalizeTransfer, resolveDownloads } from '@/lib/file-transfer/service'
import { canSeeProject } from '@/mexerica/projects/access'
import { homeFolder } from '@/mexerica/projects/schema'
import { mongoProjectStore } from '@/mexerica/projects/store'

export type ProjectChangeFile = {
  path: string
  status: 'added' | 'modified' | 'deleted' | 'renamed'
  size: number
  sha256?: string
}

export type ProjectChangesPreview =
  | { files: ProjectChangeFile[]; bytes: number; skipped: number }
  | { unavailable: 'unsupported' | 'offline' }

export type StagedProjectPackage = {
  id: string
  files: { path: string; size: number; sha256: string; groupId: string }[]
}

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
  if (!canSeeProject(project, actorId)) return { unavailable: 'unsupported' }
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
        activePath: workspace.path,
      }),
      10_000,
    )
    const result = JSON.parse(raw) as Record<string, unknown>

    if (
      !Array.isArray(result.files) ||
      !Number.isSafeInteger(result.bytes) ||
      !Number.isSafeInteger(result.skipped)
    )
      return { unavailable: 'offline' }
    const files = result.files.flatMap((entry): ProjectChangeFile[] => {
      if (!entry || typeof entry !== 'object') return []
      const file = entry as Record<string, unknown>

      if (
        !isSafeConversationRelativePath(file.path) ||
        !['added', 'modified', 'deleted', 'renamed'].includes(String(file.status)) ||
        !Number.isSafeInteger(file.size) ||
        (file.size as number) < 0 ||
        (file.sha256 !== undefined &&
          (typeof file.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(file.sha256)))
      )
        return []

      return [
        {
          path: file.path,
          status: file.status as ProjectChangeFile['status'],
          size: file.size as number,
          ...(typeof file.sha256 === 'string' ? { sha256: file.sha256 } : {}),
        },
      ]
    })

    if (files.length !== result.files.length) return { unavailable: 'offline' }

    return { files, bytes: result.bytes as number, skipped: result.skipped as number }
  } catch (error) {
    if (error instanceof AppError && error.code === 'conversation_files_unsupported')
      return { unavailable: 'unsupported' }

    return { unavailable: 'offline' }
  }
}

async function uploadProjectFile(input: {
  teamId: string
  userId: string
  runtimeId: string
  projectId: string
  folder: string
  activePath: string
  file: ProjectChangeFile
}) {
  if (!input.file.sha256)
    throw new AppError(409, 'file_changed', 'A project file changed while preparing the move.')
  const scope = { teamId: new ObjectId(input.teamId), userId: input.userId }
  const transfer = await createTransfer(scope, 'download', [
    { fileName: input.file.path.split('/').at(-1) ?? 'project-file', size: input.file.size },
  ])
  const ticket = transfer.files[0]

  if (!ticket)
    throw new AppError(503, 'runtime_file_unavailable', 'Could not prepare the project file.')
  const answer = await readLocalFile(
    input.teamId,
    input.userId,
    input.runtimeId,
    JSON.stringify({
      action: 'projectChangeUpload',
      teamId: input.teamId,
      projectId: input.projectId,
      folder: input.folder,
      activePath: input.activePath,
      path: input.file.path,
      size: input.file.size,
      sha256: input.file.sha256,
      url: ticket.uploadUrl,
    }),
    110_000,
  )
  const uploaded = JSON.parse(answer) as { size?: unknown; sha256?: unknown }

  if (uploaded.size !== input.file.size || uploaded.sha256 !== input.file.sha256)
    throw new AppError(409, 'file_changed', 'A project file changed while preparing the move.')
  if ((await finalizeTransfer(scope, transfer.groupId)).status !== 'ready')
    throw new AppError(503, 'runtime_file_unavailable', 'Could not prepare the project file.')

  return { groupId: transfer.groupId, size: input.file.size, sha256: input.file.sha256 }
}

async function verifiedSelection(
  conversation: Parameters<typeof previewProjectChanges>[0],
  userId: string,
  choices: ProjectChangeFile[],
) {
  const preview = await previewProjectChanges(conversation, userId)

  if (!preview || 'unavailable' in preview)
    throw new AppError(409, 'file_import_failed', 'Project changes are unavailable.')
  const seen = new Set<string>()
  const selected = choices.map((choice) => {
    const current = preview.files.find((file) => file.path === choice.path)

    if (
      !current ||
      seen.has(choice.path) ||
      current.status !== choice.status ||
      current.size !== choice.size ||
      current.sha256 !== choice.sha256
    )
      throw new AppError(409, 'file_changed', 'Project changes changed while preparing the move.')
    seen.add(choice.path)

    return current
  })

  if (selected.length === 0)
    throw new AppError(409, 'file_changed', 'Project changes changed while preparing the move.')

  return selected
}

/** Stages only the explicitly selected paths, then imports them as an isolated package pre-move. */
export async function carryProjectChanges(input: {
  conversation: Pick<
    AgentConversation,
    'teamId' | 'runtimeId' | 'workspace' | 'mexericaProjectId' | 'sessionId'
  >
  userId: string
  targetRuntimeId: string
  selectedFiles: ProjectChangeFile[]
}) {
  const { conversation, userId, targetRuntimeId } = input

  if (!conversation.teamId || !conversation.mexericaProjectId)
    throw new AppError(409, 'file_import_failed', 'Project changes are unavailable.')
  const runtimeId =
    conversation.workspace?.kind === 'folder'
      ? conversation.workspace.runtimeId
      : conversation.runtimeId

  if (!runtimeId) throw new AppError(409, 'file_import_failed', 'Project changes are unavailable.')
  const project = await mongoProjectStore.get(conversation.teamId, conversation.mexericaProjectId)

  if (!project || !canSeeProject(project, userId))
    throw new AppError(409, 'file_import_failed', 'Project changes are unavailable.')
  const selected = await verifiedSelection(conversation, userId, input.selectedFiles)
  const packageId = randomUUID()
  const staged: { path: string; size: number; sha256: string; groupId: string }[] = []

  for (const file of selected) {
    if (file.status === 'deleted') continue
    staged.push({
      path: file.path,
      ...(await uploadProjectFile({
        teamId: conversation.teamId,
        userId,
        runtimeId,
        projectId: conversation.mexericaProjectId,
        folder: homeFolder(project.folder),
        activePath: conversation.workspace?.kind === 'folder' ? conversation.workspace.path : '',
        file,
      })),
    })
  }
  const scope = { teamId: new ObjectId(conversation.teamId), userId }
  const manifestBytes = Buffer.from(
    JSON.stringify({
      projectChanges: selected.map(({ path, status, size, sha256 }) => ({
        path,
        status,
        size,
        ...(sha256 ? { sha256 } : {}),
      })),
    }),
  )
  const manifestTransfer = await createTransfer(scope, 'download', [
    { fileName: 'manifest.json', size: manifestBytes.byteLength },
  ])
  const manifestTicket = manifestTransfer.files[0]

  if (!manifestTicket)
    throw new AppError(503, 'runtime_file_unavailable', 'Could not prepare the project manifest.')
  const manifestUpload = await fetch(manifestTicket.uploadUrl, {
    method: 'PUT',
    body: manifestBytes,
    redirect: 'error',
  })

  if (
    !manifestUpload.ok ||
    (await finalizeTransfer(scope, manifestTransfer.groupId)).status !== 'ready'
  )
    throw new AppError(503, 'runtime_file_unavailable', 'Could not prepare the project manifest.')
  for (const file of staged) {
    const download = (await resolveDownloads(scope, file.groupId)).files[0]?.downloadUrl

    if (!download)
      throw new AppError(503, 'runtime_file_unavailable', 'Could not prepare the project file.')
    await importProjectPackageFile({
      teamId: conversation.teamId,
      userId,
      runtimeId: targetRuntimeId,
      sessionId: conversation.sessionId,
      destination: `project-changes/${packageId}/files/${file.path}`,
      url: download,
      size: file.size,
      sha256: file.sha256,
    })
  }

  // The manifest is the completion marker. Recheck source access and the exact selection
  // after the last file arrived. An interrupted package never receives this marker.
  await verifiedSelection(conversation, userId, selected)
  const manifestUrl = (await resolveDownloads(scope, manifestTransfer.groupId)).files[0]
    ?.downloadUrl

  if (!manifestUrl)
    throw new AppError(503, 'runtime_file_unavailable', 'Could not prepare the project manifest.')
  await importProjectPackageFile({
    teamId: conversation.teamId,
    userId,
    runtimeId: targetRuntimeId,
    sessionId: conversation.sessionId,
    destination: `project-changes/${packageId}/manifest.json`,
    url: manifestUrl,
    size: manifestBytes.byteLength,
    sha256: createHash('sha256').update(manifestBytes).digest('hex'),
  })

  return {
    packageId,
    path: `imported/${conversation.sessionId}/project-changes/${packageId}`,
    selected: selected.map(({ path, status }) => ({ path, status })),
  }
}
