// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { postFileTransfer } from '../atlas'

import { collectEntries, deriveArchiveName } from './local-entries'
import { uploadEntriesIndividually } from './upload-entries.ts'
import { putWithProgress } from './upload-progress.ts'
import { zipEntriesToFile } from './zip'

import type { CreatedTransfer, LocalEntry, PostTransfer, TransferGroup } from './types'
import type { UploadProgress } from './upload-progress'

/** Mexerica (MEP-725): sends the prepared files in parts instead, when the server resumes them. */
export type UploadTransfer = (
  entries: LocalEntry[],
  target: { teamId: string; sessionId?: string; label?: string },
) => Promise<TransferGroup>

let uploadTmpSeq = 0

// The backend's per-transfer file cap (config.fileTransfer.maxFiles).
const MAX_FILES_PER_TRANSFER = 20

/** Whether these picks travel as one .zip (see uploadFiles). */
export async function sendsAsOneArchive(filePaths: string[], entries: LocalEntry[]) {
  const stats = await Promise.all(filePaths.map((p) => fs.stat(p)))

  // Created items are matched back by relPath, so same-named picks from
  // different folders go in the archive.
  const distinctNames = new Set(entries.map((e) => e.relPath)).size === entries.length

  return (
    !stats.every((s) => s.isFile()) || entries.length > MAX_FILES_PER_TRANSFER || !distinctNames
  )
}

// Upload local files/directories as a transfer group:
//  - picked files upload as-is, one object each, so the agent reads them
//    directly and the chat can preview images and videos;
//  - a folder, more files than one transfer allows, or picks that share a
//    file name are packed into ONE .zip object that the agent extracts after
//    pull (structure kept, no OS junk, mirrors the download archive).
// Bytes go Electron-main → S3 directly; the backend only signs URLs.
export async function uploadFiles(
  args: {
    teamId: string
    sessionId?: string
    filePaths: string[]
    label?: string
  },
  control?: UploadProgress & { post: PostTransfer },
  transfer?: UploadTransfer,
): Promise<TransferGroup> {
  const { teamId, sessionId, filePaths, label } = args
  const entries = await collectEntries(filePaths)

  if (entries.length === 0) throw new Error('No files to upload')

  if (!(await sendsAsOneArchive(filePaths, entries))) {
    if (transfer) return transfer(entries, { teamId, sessionId, label })

    return uploadEntriesIndividually(
      teamId,
      sessionId,
      entries,
      control?.post ?? postFileTransfer,
      label,
      control?.signal,
      control?.progress,
    )
  }
  const singleDir = filePaths.length === 1 && (await fs.stat(filePaths[0]!)).isDirectory()

  return uploadEntriesAsArchive(
    teamId,
    sessionId,
    entries,
    deriveArchiveName(filePaths, singleDir, label),
    label,
    control,
    transfer,
  )
}

// Archive path: zip everything to one temp object → create intent → PUT → finalize.
async function uploadEntriesAsArchive(
  teamId: string,
  sessionId: string | undefined,
  entries: LocalEntry[],
  archiveName: string,
  label?: string,
  control?: UploadProgress & { post: PostTransfer },
  transfer?: UploadTransfer,
): Promise<TransferGroup> {
  const tmpZip = join(
    tmpdir(),
    `mexerica-upload-${String(Date.now())}-${String(uploadTmpSeq++)}.zip`,
  )

  try {
    await zipEntriesToFile(entries, tmpZip)
    control?.signal?.throwIfAborted()
    const size = (await fs.stat(tmpZip)).size

    if (transfer) {
      const zip = { path: tmpZip, relPath: archiveName, fileName: archiveName, size }
      const group = await transfer([{ ...zip, contentType: 'application/zip' }], {
        teamId,
        sessionId,
        label,
      })

      return { ...group, archive: true, archiveEntryCount: entries.length }
    }
    const post = control?.post ?? postFileTransfer
    const created = await post<CreatedTransfer>(teamId, sessionId, '', {
      direction: 'upload',
      ...(label ? { label } : {}),
      files: [
        { fileName: archiveName, relPath: archiveName, size, contentType: 'application/zip' },
      ],
    })
    const item = created.files[0]

    if (!item) throw new Error('Upload was not accepted by the server')
    if (control) {
      await putWithProgress(
        { path: tmpZip, size, contentType: 'application/zip' },
        item.uploadUrl,
        control,
      )
    } else {
      const res = await fetch(item.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/zip' },
        body: await fs.readFile(tmpZip),
      })

      if (!res.ok) throw new Error(`Upload failed for ${archiveName}: HTTP ${String(res.status)}`)
    }
    control?.signal?.throwIfAborted()
    const group = await post<TransferGroup>(teamId, sessionId, `/${created.groupId}/finalize`)

    return {
      ...group,
      archive: true,
      archiveEntryCount: entries.length,
      ...(control ? { expiresAt: created.expiresAt } : {}),
    }
  } finally {
    await fs.unlink(tmpZip).catch(() => {})
  }
}
