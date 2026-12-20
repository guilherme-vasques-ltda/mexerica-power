// MEP-1353: carrying a projectless conversation's own files to its destination
// computer. Files are staged off the source before the move commits, then a
// worker imports them on the destination with checkpoints and retries.
import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import {
  conversationFileManifest,
  stageConversationFile,
} from '@/lib/claude-code-preview/runtime-file'
import { AppError } from '@/lib/errors'

import { kickConversationFileImport } from './carry-files-worker'
import { conversationFileMoves } from './store'

import type {
  ConversationFileMove,
  ConversationFileMoveFile,
  ConversationFileMoveStatus,
} from './store'

export {
  previewConversationFiles,
  previewFilesDestination,
  sourceSupportsConversationFiles,
} from './files-preview'
export type { ConversationFilesPreview } from './files-preview'
export {
  carryDestinationPath,
  kickConversationFileImport,
  runConversationFileImport,
  startConversationFileMoveSweep,
  sweepConversationFileImports,
} from './carry-files-worker'

export type ConversationFileMoveSummary = {
  moveId: string
  count: number
  bytes: number
  status: ConversationFileMoveStatus
}

export type ConversationFileMoveStatusView = ConversationFileMoveSummary & {
  delivered: number
  failed: number
}

const STAGE_TIMEOUT_MS = 8 * 60_000

const totalBytes = (files: ConversationFileMoveFile[]) =>
  files.reduce((sum, file) => sum + file.size, 0)

function summary(record: ConversationFileMove): ConversationFileMoveSummary {
  return {
    moveId: record._id,
    count: record.files.length,
    bytes: totalBytes(record.files),
    status: record.status,
  }
}

export function conversationFileMoveView(
  record: ConversationFileMove,
): ConversationFileMoveStatusView {
  return {
    ...summary(record),
    delivered: record.files.filter((file) => file.state === 'delivered').length,
    failed: record.files.filter((file) => file.state === 'failed').length,
  }
}

function stageTimeout() {
  return new AppError(
    504,
    'conversation_files_timeout',
    "Moving this conversation's files took too long. Try again.",
  )
}

async function withinDeadline<T>(promise: Promise<T>, deadline: number): Promise<T> {
  const remaining = deadline - Date.now()

  if (remaining <= 0) throw stageTimeout()
  let timer: ReturnType<typeof setTimeout> | undefined

  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(stageTimeout()), remaining)
        timer.unref?.()
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/** Runs inside `moveConversationRuntime` before it commits: stages every file off the source. */
export async function stageConversationMoveFiles(input: {
  teamId: string
  userId: string
  sessionId: string
  fromRuntimeId: string
  toRuntimeId: string
  sourceHomeEpoch: number
}): Promise<ConversationFileMoveSummary> {
  const deadline = Date.now() + STAGE_TIMEOUT_MS
  let moveId: string | undefined

  try {
    const manifest = await withinDeadline(
      conversationFileManifest(input.teamId, input.userId, input.fromRuntimeId, input.sessionId),
      deadline,
    )

    if (manifest.overLimit)
      throw new AppError(
        409,
        'conversation_files_over_limit',
        "This conversation's files are too large to move. Move it without its files.",
      )
    const now = new Date()

    moveId = randomUUID()
    let files: ConversationFileMoveFile[] = manifest.files.map((file) => ({
      area: file.area,
      path: file.path,
      size: file.size,
      sha256: file.sha256,
      state: 'pending',
    }))
    const record: ConversationFileMove = {
      _id: moveId,
      teamId: input.teamId,
      userId: input.userId,
      sessionId: input.sessionId,
      fromRuntimeId: input.fromRuntimeId,
      toRuntimeId: input.toRuntimeId,
      sourceHomeEpoch: input.sourceHomeEpoch,
      files,
      status: 'staging',
      createdAt: now,
      expiresAt: new Date(now.getTime() + config.fileTransfer.ttlSeconds * 1000),
    }

    await conversationFileMoves().insertOne(record)
    for (let index = 0; index < files.length; index++) {
      const file = files[index]

      if (!file) continue
      if (!Number.isSafeInteger(input.sourceHomeEpoch) || input.sourceHomeEpoch < 0)
        throw new AppError(400, 'invalid_path', 'Invalid file path.')
      const staged = await withinDeadline(
        stageConversationFile(input.teamId, input.userId, input.fromRuntimeId, input.sessionId, {
          area: file.area,
          path: file.path,
        }),
        deadline,
      )

      if (staged.size !== file.size)
        throw new AppError(409, 'file_changed', 'A file changed while the conversation was moving.')
      files = files.map((entry, at) =>
        at === index ? { ...entry, state: 'staged', groupId: staged.groupId } : entry,
      )
      await conversationFileMoves().updateOne(
        { _id: moveId, status: 'staging' },
        { $set: { files: files.map((entry) => ({ ...entry })) } },
      )
    }

    return { moveId, count: files.length, bytes: totalBytes(files), status: 'staging' }
  } catch (error) {
    if (moveId)
      await conversationFileMoves()
        .updateOne({ _id: moveId, status: 'staging' }, { $set: { status: 'failed' } })
        .catch(() => {})
    throw error
  }
}

/** A staged move whose conversation never moved: its copies are not imported anywhere. */
export async function abandonConversationFileMove(moveId: string): Promise<void> {
  await conversationFileMoves()
    .updateOne({ _id: moveId, status: 'staging' }, { $set: { status: 'failed' } })
    .catch(() => {})
}

export async function beginConversationFileImport(
  moveId: string,
): Promise<ConversationFileMoveSummary> {
  const updated = await conversationFileMoves().findOneAndUpdate(
    { _id: moveId, status: 'staging' },
    { $set: { status: 'importing' } },
    { returnDocument: 'after' },
  )
  const record = updated ?? (await conversationFileMoves().findOne({ _id: moveId }))

  if (!record) throw new AppError(404, 'not_found', 'File move not found')
  if (record.status === 'importing') kickConversationFileImport(moveId)

  return summary(record)
}

export async function latestConversationFileMove(
  teamId: string,
  userId: string,
  sessionId: string,
): Promise<ConversationFileMove | null> {
  const [record] = await conversationFileMoves()
    .find({ teamId, userId, sessionId })
    .sort({ createdAt: -1 })
    .limit(1)
    .toArray()

  return record ?? null
}

export async function retryConversationFileMove(
  teamId: string,
  userId: string,
  sessionId: string,
): Promise<ConversationFileMove | null> {
  const record = await latestConversationFileMove(teamId, userId, sessionId)

  if (!record) return null
  if (record.status === 'failed' || record.status === 'partial') {
    const files = record.files.map((file) =>
      file.state === 'failed' && file.groupId ? { ...file, state: 'staged' as const } : file,
    )

    await conversationFileMoves().updateOne(
      { _id: record._id, status: record.status, expiresAt: { $gt: new Date() } },
      { $set: { files, status: 'importing' }, $unset: { retryAfter: '' } },
    )
  } else
    await conversationFileMoves().updateOne({ _id: record._id }, { $unset: { retryAfter: '' } })

  return conversationFileMoves().findOne({ _id: record._id })
}
