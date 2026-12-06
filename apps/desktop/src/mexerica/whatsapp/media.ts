// The bot's saved WhatsApp media (MEP-253 I1b): which files they are, what kind, which can be shown
// in the app, and how a selection is cut into removals the server takes.
import { MEDIA_REMOVAL_MAX } from '../files/whatsapp-media.ts'

import type { StoredFile } from '../files/contract.ts'
import type { MediaRemoval } from '../files/whatsapp-media.ts'
import type { MediaKind } from './messages.ts'

export type Period = 'any' | 'week' | 'month' | 'older-month' | 'older-quarter'

export const PERIODS: readonly Period[] = ['any', 'week', 'month', 'older-month', 'older-quarter']

const DAY_MS = 24 * 60 * 60 * 1000

/** What the app plays or shows itself; anything else is only downloaded, never opened here. */
const SHOWN: Record<MediaKind, readonly string[]> = {
  image: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
  audio: ['audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/webm', 'audio/wav'],
  video: ['video/mp4', 'video/webm'],
  document: [],
}

const baseType = (contentType: string | null) =>
  (contentType ?? '').split(';')[0]?.trim().toLowerCase() ?? ''

export function kindOf(contentType: string | null): MediaKind {
  const type = baseType(contentType)

  if (type.startsWith('image/')) return 'image'
  if (type.startsWith('audio/')) return 'audio'
  if (type.startsWith('video/')) return 'video'

  return 'document'
}

/** The type the bytes are shown as, or null when this kind of file is not shown in the app. */
export function shownType(kind: MediaKind, contentType: string | null): string | null {
  const type = baseType(contentType)

  return SHOWN[kind].includes(type) ? type : null
}

/** The bot's WhatsApp media among the files of its `whatsapp` folder, newest first. */
export function mediaFiles(files: readonly StoredFile[]): StoredFile[] {
  return files
    .filter((file) => file.origin === 'whatsapp' && !file.trashedAt)
    .sort((a, b) => arrivedAt(b).localeCompare(arrivedAt(a)))
}

/** When the media arrived on WhatsApp; an older file has only when it was saved. */
export const arrivedAt = (file: StoredFile) => file.whatsapp?.at ?? file.createdAt

export function inPeriod(file: StoredFile, period: Period, now = Date.now()): boolean {
  if (period === 'any') return true
  const age = now - new Date(arrivedAt(file)).getTime()

  if (Number.isNaN(age)) return false
  if (period === 'week') return age <= 7 * DAY_MS
  if (period === 'month') return age <= 30 * DAY_MS
  if (period === 'older-month') return age > 30 * DAY_MS

  return age > 90 * DAY_MS
}

export const totalBytes = (files: readonly StoredFile[]) =>
  files.reduce((sum, file) => sum + file.size, 0)

/** A selection in turns the server takes in one removal each. */
export function removalBatches(fileIds: readonly string[]): string[][] {
  const unique = [...new Set(fileIds)]
  const batches: string[][] = []

  for (let at = 0; at < unique.length; at += MEDIA_REMOVAL_MAX)
    batches.push(unique.slice(at, at + MEDIA_REMOVAL_MAX))

  return batches
}

/**
 * Removes a selection in turns. When a turn fails after others removed media, what was removed
 * is still told, that turn and the rest count as not removed and `error` says why; a first
 * turn that fails throws.
 */
export async function removeInTurns(
  fileIds: readonly string[],
  removeTurn: (fileIds: string[]) => Promise<MediaRemoval>,
): Promise<MediaRemoval & { error?: unknown }> {
  const total: MediaRemoval = { removed: [], failed: [], freedBytes: 0 }
  const batches = removalBatches(fileIds)

  for (const [at, batch] of batches.entries()) {
    try {
      const answer = await removeTurn(batch)

      total.removed.push(...answer.removed)
      total.failed.push(...answer.failed)
      total.freedBytes += answer.freedBytes
    } catch (error) {
      if (!total.removed.length) throw error
      total.failed.push(...batches.slice(at).flat())

      return { ...total, error }
    }
  }

  return total
}
