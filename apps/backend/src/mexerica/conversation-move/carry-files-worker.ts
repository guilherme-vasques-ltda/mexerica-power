// MEP-1353: imports a moved conversation's staged files on the destination with
// leases, checkpoints, retries and a sweep.
import { randomUUID } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { importRuntimeFile } from '@/lib/claude-code-preview/runtime-file'
import { AppError } from '@/lib/errors'
import { resolveDownloads } from '@/lib/file-transfer/service'
import { logError } from '@/lib/observability'

import { isSafeConversationRelativePath } from './files-manifest'
import { conversationFileMoves } from './store'

import type {
  ConversationFileMove,
  ConversationFileMoveFile,
  ConversationFileMoveStatus,
} from './store'

const LEASE_MS = 2 * 60_000
const RETRY_DELAY_MS = 60_000
const SWEEP_INTERVAL_MS = 60_000
const SWEEP_BATCH = 50

export function carryDestinationPath(
  record: Pick<ConversationFileMove, 'sourceHomeEpoch'>,
  file: Pick<ConversationFileMoveFile, 'area' | 'path'>,
): string {
  return file.area === 'home' ? `home-${record.sourceHomeEpoch}/${file.path}` : file.path
}

export function kickConversationFileImport(moveId: string) {
  void runConversationFileImport(moveId).catch((error: unknown) => {
    logError('mexerica.conversation_files.worker_failed', error, { move_id: moveId })
  })
}

async function expireIfPast(moveId: string) {
  await conversationFileMoves()
    .updateOne(
      {
        _id: moveId,
        status: { $in: ['importing', 'staging'] },
        expiresAt: { $lte: new Date() },
      },
      {
        $set: { status: 'expired' },
        $unset: { lease: '', leaseUntil: '', retryAfter: '' },
      },
    )
    .catch(() => {})
}

function isRetryable(error: unknown) {
  return error instanceof AppError && (error.code === 'runtime_offline' || error.status >= 500)
}

function isExpiredTransfer(error: unknown) {
  return error instanceof AppError && (error.code === 'transfer_expired' || error.status === 410)
}

async function finish(
  moveId: string,
  lease: string,
  files: ConversationFileMoveFile[],
  status: ConversationFileMoveStatus,
) {
  const saved = await conversationFileMoves().updateOne(
    { _id: moveId, lease, status: 'importing' },
    {
      $set: { files: files.map((entry) => ({ ...entry })), status },
      $unset: { lease: '', leaseUntil: '', retryAfter: '' },
    },
  )

  return saved.matchedCount > 0
}

async function checkpoint(moveId: string, lease: string, files: ConversationFileMoveFile[]) {
  const saved = await conversationFileMoves().updateOne(
    { _id: moveId, lease, status: 'importing' },
    {
      $set: {
        files: files.map((entry) => ({ ...entry })),
        leaseUntil: new Date(Date.now() + LEASE_MS),
      },
    },
  )

  return saved.matchedCount > 0
}

async function stampMovedFiles(record: ConversationFileMove) {
  await agentConversations()
    .updateOne(
      {
        sessionId: record.sessionId,
        teamId: record.teamId,
        userId: record.userId,
        runtimeId: record.toRuntimeId,
      },
      {
        $set: {
          mexericaMovedFiles: { folder: `imported/${record.sessionId}`, at: new Date() },
        },
      },
    )
    .catch((error: unknown) => {
      logError('mexerica.conversation_files.marker_failed', error, { move_id: record._id })
    })
}

async function importStagedFile(record: ConversationFileMove, file: ConversationFileMoveFile) {
  if (!Number.isSafeInteger(record.sourceHomeEpoch) || record.sourceHomeEpoch < 0 || !file.groupId)
    throw new AppError(409, 'file_import_failed', 'The staged file is not ready.')
  const destination = carryDestinationPath(record, file)

  if (!isSafeConversationRelativePath(destination))
    throw new AppError(409, 'file_import_failed', 'The staged file has an invalid path.')
  const downloads = await resolveDownloads(
    { teamId: new ObjectId(record.teamId), userId: record.userId },
    file.groupId,
  )
  const url = downloads.files[0]?.downloadUrl

  if (!url) throw new AppError(409, 'file_import_failed', 'The staged file is not ready.')
  await importRuntimeFile({
    teamId: record.teamId,
    userId: record.userId,
    runtimeId: record.toRuntimeId,
    sessionId: record.sessionId,
    destination,
    url,
    size: file.size,
    sha256: file.sha256,
  })
}

async function stillOnDestination(record: ConversationFileMove) {
  const conversation = await agentConversations().findOne({
    sessionId: record.sessionId,
    teamId: record.teamId,
  })

  return Boolean(conversation && conversation.runtimeId === record.toRuntimeId)
}

export async function runConversationFileImport(moveId: string): Promise<void> {
  await expireIfPast(moveId)
  const now = new Date()
  const lease = randomUUID()
  const record = await conversationFileMoves().findOneAndUpdate(
    {
      _id: moveId,
      status: 'importing',
      expiresAt: { $gt: now },
      $or: [{ leaseUntil: { $exists: false } }, { leaseUntil: { $lt: now } }],
    },
    { $set: { lease, leaseUntil: new Date(now.getTime() + LEASE_MS) } },
    { returnDocument: 'after' },
  )

  if (!record) return
  if (record.retryAfter && record.retryAfter.getTime() > now.getTime()) {
    await conversationFileMoves()
      .updateOne({ _id: moveId, lease }, { $unset: { lease: '', leaseUntil: '' } })
      .catch(() => {})

    return
  }
  let files = record.files.map((file) => ({ ...file }))

  for (let index = 0; index < files.length; index++) {
    const file = files[index]!

    if (file.state !== 'staged') continue
    if (record.expiresAt.getTime() <= Date.now()) {
      await finish(moveId, lease, files, 'expired')

      return
    }
    if (!(await stillOnDestination(record))) {
      await finish(moveId, lease, files, 'superseded')

      return
    }
    const renewed = await conversationFileMoves().updateOne(
      { _id: moveId, lease, status: 'importing' },
      { $set: { leaseUntil: new Date(Date.now() + LEASE_MS) } },
    )

    if (!renewed.matchedCount) return
    try {
      await importStagedFile(record, file)
      files = files.map((entry, at) => (at === index ? { ...entry, state: 'delivered' } : entry))
      if (!(await checkpoint(moveId, lease, files))) return
    } catch (error) {
      if (isExpiredTransfer(error)) {
        await finish(moveId, lease, files, 'expired')

        return
      }
      if (isRetryable(error)) {
        await conversationFileMoves().updateOne(
          { _id: moveId, lease, status: 'importing' },
          {
            $set: {
              files: files.map((entry) => ({ ...entry })),
              retryAfter: new Date(Date.now() + RETRY_DELAY_MS),
            },
            $unset: { lease: '', leaseUntil: '' },
          },
        )

        return
      }
      files = files.map((entry, at) => (at === index ? { ...entry, state: 'failed' } : entry))
      if (!(await checkpoint(moveId, lease, files))) return
    }
  }
  const failed = files.filter((file) => file.state === 'failed').length
  const delivered = files.filter((file) => file.state === 'delivered').length
  const status: ConversationFileMoveStatus =
    failed === 0 ? 'done' : delivered === 0 ? 'failed' : 'partial'

  if (!(await finish(moveId, lease, files, status))) return
  if (status === 'done' || status === 'partial') await stampMovedFiles(record)
}

export async function sweepConversationFileImports(): Promise<void> {
  const now = new Date()

  await conversationFileMoves().updateMany(
    {
      status: { $in: ['importing', 'staging'] },
      expiresAt: { $lte: now },
    },
    {
      $set: { status: 'expired' },
      $unset: { lease: '', leaseUntil: '', retryAfter: '' },
    },
  )
  const due = await conversationFileMoves()
    .find({ status: 'importing', expiresAt: { $gt: now } })
    .limit(SWEEP_BATCH)
    .toArray()

  for (const record of due) {
    if (record.retryAfter && record.retryAfter.getTime() > now.getTime()) continue
    if (record.leaseUntil && record.leaseUntil.getTime() > now.getTime()) continue
    await runConversationFileImport(record._id)
  }
}

export function startConversationFileMoveSweep(): () => void {
  let running = false
  const sweep = async () => {
    if (running) return
    running = true
    try {
      await sweepConversationFileImports()
    } catch (error) {
      logError('mexerica.conversation_files.sweep_failed', error)
    } finally {
      running = false
    }
  }
  const timer = setInterval(() => void sweep(), SWEEP_INTERVAL_MS)

  timer.unref()
  void sweep()

  return () => {
    clearInterval(timer)
  }
}
