// Original clean-room implementation for Mexerica (MEP-898).
import { MAX_ATTACHMENT_NAMES_CHARS, MAX_MESSAGE_TEXT_CHARS } from './types'

import type { MessageSearchAttachmentEntry } from './types'

const MAX_SENDER_NAME_CHARS = 120

type RawRecord = Record<string, unknown>

function asRecord(value: unknown): RawRecord | null {
  return value && typeof value === 'object' ? (value as RawRecord) : null
}

function asNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()

  return trimmed || undefined
}

function pushTransferFiles(target: MessageSearchAttachmentEntry[], transfer: RawRecord): void {
  const groupId = asNonEmptyString(transfer.groupId)
  const rawFiles = Array.isArray(transfer.files) ? transfer.files : []

  if (rawFiles.length > 0) {
    for (const rawFile of rawFiles) {
      const file = asRecord(rawFile)
      const fileName = asNonEmptyString(file?.fileName ?? file?.name)

      if (!fileName) continue
      const fileId = asNonEmptyString(file?.fileId ?? file?.id)
      const mimeType = asNonEmptyString(file?.contentType ?? file?.mimeType)

      target.push({
        ...(groupId ? { groupId } : {}),
        ...(fileId ? { fileId } : {}),
        fileName,
        ...(mimeType ? { mimeType } : {}),
      })
    }

    return
  }

  if (groupId) {
    const fileName = asNonEmptyString(transfer.fileName ?? transfer.name) ?? ''

    target.push({ groupId, fileName })
  }
}

function isDataUrlText(text: string): boolean {
  const trimmed = text.trimStart()

  return trimmed.startsWith('data:') && trimmed.includes(';base64,')
}

export function extractAttachmentNames(entries: readonly MessageSearchAttachmentEntry[]): string {
  const seen = new Set<string>()
  const names: string[] = []

  for (const entry of entries) {
    const name = entry.fileName.trim()

    if (!name || seen.has(name)) continue
    seen.add(name)
    names.push(name)
  }

  return names.join('\n').slice(0, MAX_ATTACHMENT_NAMES_CHARS)
}

export function extractSenderName(metadata: unknown): string | undefined {
  const record = asRecord(metadata)
  const sender = asRecord(record?.sender)
  const displayName = asNonEmptyString(sender?.displayName)

  return displayName ? displayName.slice(0, MAX_SENDER_NAME_CHARS) : undefined
}

function plainPartText(part: RawRecord): string {
  const text = typeof part.text === 'string' ? part.text.trim() : ''

  return text && !isDataUrlText(text) ? text : ''
}

/** The same searchable text, with the limit reported to the Agent. */
export function conversationSearchText(parts: readonly unknown[]) {
  const full = parts
    .map((raw) => {
      const part = asRecord(raw)

      return part?.type === 'text' ? plainPartText(part) : ''
    })
    .filter(Boolean)
    .join('\n')

  return {
    messageText: full.slice(0, MAX_MESSAGE_TEXT_CHARS),
    textLimited: full.length > MAX_MESSAGE_TEXT_CHARS,
  }
}

export function extractPartsForSearch(parts: readonly unknown[]): {
  messageText: string
  attachments: MessageSearchAttachmentEntry[]
  attachmentNames: string
} {
  const textChunks: string[] = []
  const attachments: MessageSearchAttachmentEntry[] = []

  for (const raw of parts) {
    const part = asRecord(raw)

    if (!part) continue
    const type = typeof part.type === 'string' ? part.type : ''

    if (type === 'text') {
      const text = plainPartText(part)

      if (text) textChunks.push(text)
      continue
    }

    if (type === 'transfer-upload' || type === 'transfer-download') {
      pushTransferFiles(attachments, part)
      continue
    }

    if (type === 'data-attachment') {
      const nested = asRecord(part.data)

      if (nested && (nested.type === 'transfer-upload' || nested.type === 'transfer-download')) {
        pushTransferFiles(attachments, nested)
      }
      continue
    }

    if (type === 'file') {
      const fileName = asNonEmptyString(part.filename ?? part.name)

      if (!fileName) continue
      const mimeType = asNonEmptyString(part.mediaType ?? part.mimeType)

      attachments.push({
        fileName,
        ...(mimeType ? { mimeType } : {}),
      })
    }
  }

  const messageText = textChunks.join('\n').trim().slice(0, MAX_MESSAGE_TEXT_CHARS)
  const attachmentNames = extractAttachmentNames(attachments)

  return { messageText, attachments, attachmentNames }
}
