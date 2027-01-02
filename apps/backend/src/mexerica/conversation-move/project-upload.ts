import { ObjectId } from 'mongodb'

import type { ProjectChangeFile } from './project-changes'

import { readLocalFile } from '@/lib/claude-code-preview/runtime-file'
import { AppError } from '@/lib/errors'
import { createTransfer, finalizeTransfer } from '@/lib/file-transfer/service'

export async function uploadProjectFile(input: {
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
