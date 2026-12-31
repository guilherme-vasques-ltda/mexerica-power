// The files a Captain delivered with a message, as the app may see them.
import { z } from 'zod'

import { AppError } from '@/lib/errors'

import { capyId } from './personal-capy-schema'
import { hash } from './store'

import type { capyView } from './personal-capy-view'
import type { ContentfulStatusCode } from 'hono/utils/http-status'

/** A message never shows more files than this. */
export const CAPY_FILE_LIMIT = 20

/** A refusal whose plain message reaches the app, whatever its status. */
export class CapyFileError extends AppError {}

const refusal = (status: ContentfulStatusCode, code: string, message: string) => () =>
  new CapyFileError(status, code, message)

/** Carries the file as it is now, so the app asks again without reading the conversation. */
export const fileChanged = (file: object) =>
  new CapyFileError(409, 'capy_file_changed', 'This file changed in Capy.', { file })
export const fileUnavailable = refusal(404, 'capy_file_unavailable', 'This file is not available.')
export const fileTooLarge = refusal(413, 'storage_file_too_large', 'This file is too large')
export const noRoom = refusal(507, 'storage_quota_exceeded', 'There is no room left for this file')
export const incompleteDownload = refusal(
  502,
  'capy_file_incomplete',
  'The file did not arrive in full. Try again.',
)
export const placeOffline = refusal(
  503,
  'storage_provider_unavailable',
  'Where this file goes is not available right now.',
)
export const folderGone = refusal(404, 'capy_folder_unavailable', 'This folder is not available.')

const delivered = z.object({
  file: z.object({
    fileId: capyId,
    name: z.string(),
    mediaType: z.string(),
    sizeBytes: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    contentSha: z.string().max(200).optional(),
  }),
})
const reference = z.object({ fileId: capyId, version: z.string().min(1) })

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

/**
 * A message's delivered files. One in a shape this server does not know is left out, and so is
 * where Capy keeps it: paths, hashes' meaning and addresses never reach the app.
 */
export function messageFiles(
  message: { attachments?: unknown; references?: unknown },
  { filterText, display }: ReturnType<typeof capyView>,
) {
  const versions = new Map(
    list(message.references).flatMap((raw) => {
      const found = reference.safeParse(raw)

      return found.success ? [[found.data.fileId, display(found.data.version, 100)] as const] : []
    }),
  )
  const seen = new Set<string>()

  return list(message.attachments)
    .flatMap((raw) => {
      const found = delivered.safeParse(raw)

      if (!found.success) return []
      const { fileId: id, name, mediaType, sizeBytes: size, contentSha } = found.data.file

      if (seen.has(id) || filterText(id) !== id) return []
      seen.add(id)
      const version = versions.get(id)

      return [
        {
          id,
          name: display(name, 255) || 'file',
          size,
          type: display(mediaType, 127),
          ...(version ? { version } : {}),
          // Tells two contents apart without saying anything about Capy's hash.
          ...(contentSha ? { mark: hash(contentSha) } : {}),
          contentSha,
        },
      ]
    })
    .slice(0, CAPY_FILE_LIMIT)
}

export type CapyFile = ReturnType<typeof messageFiles>[number]

/** When a message with files was written, where Capy says it in a form we know. */
export function sentAt({ createdAt }: { createdAt?: unknown }) {
  const found = z.iso.datetime({ offset: true }).safeParse(createdAt)

  return found.success ? { at: found.data } : {}
}

export const shownFile = ({ contentSha: _, ...file }: CapyFile) => file
