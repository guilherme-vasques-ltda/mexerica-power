import { bodyLimit } from 'hono/body-limit'

import { AppError } from '@/lib/errors'

import { MAX_SKILL_UPLOAD_BYTES } from './service'

/** File limit plus multipart field names, boundaries, and disposition headers. */
export const MAX_SKILL_UPLOAD_REQUEST_BYTES = MAX_SKILL_UPLOAD_BYTES + 256 * 1024

export const skillUploadBodyLimit = bodyLimit({
  maxSize: MAX_SKILL_UPLOAD_REQUEST_BYTES,
  onError: (c) =>
    c.json(
      {
        error: {
          code: 'skill_upload_too_large',
          message: `Upload exceeds ${String(MAX_SKILL_UPLOAD_BYTES)} bytes`,
          requestId: c.get('requestId'),
        },
      },
      413,
    ),
})

/** The object key and file of an upload form, checked. */
export function parseSkillUpload(body: Record<string, unknown>): {
  key: string
  file: File
  /** The skill's name, when the person accepted what the check found in it. */
  accepted: string[]
} {
  const { key, file, accepted } = body

  if (typeof key !== 'string' || !key.trim()) {
    throw new AppError(400, 'invalid_input', 'key is required')
  }
  if (!(file instanceof File)) {
    throw new AppError(400, 'invalid_input', 'file is required')
  }
  if (file.size > MAX_SKILL_UPLOAD_BYTES) {
    throw new AppError(
      413,
      'skill_upload_too_large',
      `Upload exceeds ${String(MAX_SKILL_UPLOAD_BYTES)} bytes`,
    )
  }

  return { key, file, accepted: typeof accepted === 'string' ? [accepted] : [] }
}
