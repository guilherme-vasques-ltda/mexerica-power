// Original clean-room implementation for Mexerica (MEP-898).
import { redactSignedTokens } from '@/lib/claude-code-preview/mcp-token'
import { findSecrets, redactTokenShapes } from '@/lib/secrets/scan'

import { extractAttachmentNames } from './extract-parts'
import { PAGE_BREAK } from './snippet'
import { attachmentTexts, messageSearchIndex } from './store'
import { MAX_ATTACHMENT_TEXT_CHARS, MAX_PER_ATTACHMENT_CHARS } from './types'

import type {
  AttachmentTextDoc,
  AttachmentTextRecord,
  MessageSearchAttachmentEntry,
  MessageSearchDoc,
} from './types'

export type AttachmentTextContractDeps = {
  attachmentTextsCollection?: () => ReturnType<typeof attachmentTexts>
  messageSearchIndexCollection?: () => ReturnType<typeof messageSearchIndex>
  now?: () => Date
}

function stripDisallowedControlChars(raw: string): string {
  let out = ''

  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i)
    // A form feed ends a page.
    const isKeepWhitespace = code === 0x09 || code === 0x0a || code === 0x0c || code === 0x0d
    const isCtrl = (code >= 0 && code <= 0x1f) || (code >= 0x7f && code <= 0x9f)

    if (isCtrl && !isKeepWhitespace) continue
    out += raw.charAt(i)
  }

  return out
}

export async function sanitizeExtractedAttachmentText(
  raw: string,
): Promise<{ text: string; truncated: boolean }> {
  const cleaned = stripDisallowedControlChars(raw)
    .split(PAGE_BREAK)
    .map((page) => page.trim())
    .join(PAGE_BREAK)
  const truncated = cleaned.length > MAX_PER_ATTACHMENT_CHARS
  const bounded = cleaned.slice(0, MAX_PER_ATTACHMENT_CHARS * 2)
  const signedRedacted = redactSignedTokens(bounded)
  const hasShapes = (await findSecrets(signedRedacted, 'tokenShapes')).length > 0
  const finalRedacted = hasShapes ? await redactTokenShapes(signedRedacted) : signedRedacted

  return {
    text: finalRedacted.slice(0, MAX_PER_ATTACHMENT_CHARS),
    truncated,
  }
}

export function attachmentTextId(
  teamId: string,
  groupId: string,
  fileId?: string,
  fileName?: string,
  sessionId?: string,
): string {
  const cleanId = fileId?.trim() ?? ''
  const cleanName = fileName?.trim() ?? ''
  const key = (cleanId || cleanName || 'file').slice(0, 200)

  return [teamId, ...(sessionId ? [sessionId] : []), groupId, key].join(':')
}

function matchesAttachmentEntry(
  entry: MessageSearchAttachmentEntry,
  record: Pick<AttachmentTextDoc, 'groupId' | 'fileId' | 'fileName'>,
): boolean {
  if (entry.groupId !== record.groupId) return false
  if (entry.fileId && record.fileId) return entry.fileId === record.fileId
  if (!entry.fileName) return true

  return entry.fileName === record.fileName
}

export function mergeAttachmentTexts(
  entries: readonly MessageSearchAttachmentEntry[],
  storedTexts: readonly AttachmentTextDoc[],
): {
  attachments: MessageSearchAttachmentEntry[]
  attachmentNames: string
  attachmentText: string
} {
  const read = storedTexts.filter((stored) => (stored.state ?? 'read') === 'read')
  const merged: MessageSearchAttachmentEntry[] = entries.map((entry) => {
    const match = read.find((stored) => matchesAttachmentEntry(entry, stored))

    if (!match) return entry

    return {
      ...entry,
      fileName: entry.fileName || match.fileName,
      ...(match.mimeType && !entry.mimeType ? { mimeType: match.mimeType } : {}),
      extractedText: match.extractedText,
      extractedAt: match.extractedAt,
      missingPages: match.missingPages,
      extractorVersion: match.extractorVersion,
      ...(match.fileId && !entry.fileId ? { fileId: match.fileId } : {}),
      ...(match.uploadedBy ? { uploadedBy: match.uploadedBy } : {}),
    }
  })

  for (const stored of read) {
    const alreadyCovered = merged.some((entry) => matchesAttachmentEntry(entry, stored))

    if (alreadyCovered) continue
    merged.push({
      groupId: stored.groupId,
      ...(stored.fileId ? { fileId: stored.fileId } : {}),
      fileName: stored.fileName,
      ...(stored.mimeType ? { mimeType: stored.mimeType } : {}),
      extractedText: stored.extractedText,
      extractedAt: stored.extractedAt,
      missingPages: stored.missingPages,
      extractorVersion: stored.extractorVersion,
      ...(stored.uploadedBy ? { uploadedBy: stored.uploadedBy } : {}),
    })
  }

  const attachmentNames = extractAttachmentNames(merged)
  const attachmentText = merged
    .map((entry) => entry.extractedText?.trim() ?? '')
    .filter(Boolean)
    .join('\n\n')
    .slice(0, MAX_ATTACHMENT_TEXT_CHARS)

  return { attachments: merged, attachmentNames, attachmentText }
}

export async function loadAttachmentTextsForGroups(
  teamId: string,
  groupIds: readonly string[],
  deps?: AttachmentTextContractDeps,
): Promise<AttachmentTextDoc[]> {
  const unique = [...new Set(groupIds.map((id) => id.trim()).filter(Boolean))]

  if (!teamId || unique.length === 0) return []
  const col = (deps?.attachmentTextsCollection ?? attachmentTexts)()

  return await col.find({ teamId, groupId: { $in: unique } }).toArray()
}

export async function recordAttachmentExtractedText(
  record: AttachmentTextRecord,
  deps?: AttachmentTextContractDeps,
): Promise<{ updatedMessages: number }> {
  const teamId = record.teamId.trim()
  const groupId = record.groupId.trim()
  const fileName = record.fileName.trim()

  if (!teamId || !groupId || !fileName) {
    throw new Error('recordAttachmentExtractedText requires teamId, groupId and fileName')
  }

  const now = (deps?.now ?? (() => new Date()))()
  const extractedAt = record.extractedAt ?? now
  const extractorVersion = record.extractorVersion ?? 1
  const { text: extractedText, truncated } = await sanitizeExtractedAttachmentText(
    record.extractedText,
  )
  const docId = attachmentTextId(teamId, groupId, record.fileId, fileName, record.sessionId)
  const storedDoc: AttachmentTextDoc = {
    _id: docId,
    state: 'read',
    teamId,
    ...(record.sessionId ? { sessionId: record.sessionId } : {}),
    groupId,
    ...(record.fileId ? { fileId: record.fileId } : {}),
    fileName,
    ...(record.mimeType ? { mimeType: record.mimeType } : {}),
    extractedText,
    truncated: truncated || record.partial === true,
    missingPages: record.missingPages ?? [],
    extractorVersion,
    extractedAt,
    updatedAt: now,
  }
  const attCol = (deps?.attachmentTextsCollection ?? attachmentTexts)()
  const idxCol = (deps?.messageSearchIndexCollection ?? messageSearchIndex)()

  if (record.queued) {
    const waiting = await attCol.findOneAndUpdate(
      { _id: docId, state: 'pending' },
      { $set: storedDoc, $unset: { retryAt: '', attempts: '' } },
      { returnDocument: 'after' },
    )

    if (!waiting) return { updatedMessages: 0 }
    Object.assign(storedDoc, waiting)
  } else {
    await attCol.updateOne({ _id: docId }, { $set: storedDoc }, { upsert: true })
  }

  const matchingDocs = await idxCol
    .find({
      teamId,
      ...(record.sessionId ? { sessionId: record.sessionId } : {}),
      'attachments.groupId': groupId,
    })
    .toArray()
  let updatedMessages = 0

  for (const doc of matchingDocs) {
    const updated = mergeAttachmentTexts(doc.attachments, [storedDoc])

    await idxCol.updateOne(
      { _id: doc._id },
      {
        $set: {
          attachments: updated.attachments,
          attachmentNames: updated.attachmentNames,
          attachmentText: updated.attachmentText,
          indexedAt: now,
        } satisfies Partial<MessageSearchDoc>,
      },
    )
    updatedMessages += 1
  }

  return { updatedMessages }
}
