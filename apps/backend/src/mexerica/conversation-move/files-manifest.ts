// MEP-1353: the bounded manifest of a conversation's own files on a runtime, and the
// validation of the paths that name one of them.
import { parseRuntimeFile } from '@/lib/claude-code-preview/runtime-file-codec'
import {
  MANIFEST_MAX_FILE_BYTES,
  MANIFEST_MAX_FILES,
  MANIFEST_MAX_PATH,
  MANIFEST_MAX_TOTAL_BYTES,
  RUNTIME_FILE_OUTPUT_MAX,
} from '@/lib/claude-code-preview/runtime-file-program'
import { AppError } from '@/lib/errors'

export const CONVERSATION_SESSION_ID = /^[a-zA-Z0-9-]{1,100}$/

const OVER_LIMIT_REASONS = ['files', 'file_size', 'total', 'path'] as const

export type ConversationFileArea = 'home' | 'imported'

export type ConversationFileEntry = {
  area: ConversationFileArea
  path: string
  size: number
  sha256: string
}

export type ConversationFileManifest = {
  files: ConversationFileEntry[]
  count: number
  bytes: number
  skipped: number
  overLimit?: (typeof OVER_LIMIT_REASONS)[number]
}

const unavailable = () =>
  new AppError(
    503,
    'runtime_file_unavailable',
    'The source agent is offline or does not support file preview.',
  )

export function isSafeConversationRelativePath(value: unknown): value is string {
  if (
    typeof value !== 'string' ||
    !value ||
    value.length > MANIFEST_MAX_PATH ||
    value.includes('\0') ||
    value.includes('\\') ||
    value.startsWith('/')
  )
    return false

  return value
    .split('/')
    .every(
      (part) =>
        Boolean(part) &&
        part !== '.' &&
        part !== '..' &&
        !part.startsWith('.') &&
        !/^mexerica-secret-/i.test(part),
    )
}

export function parseConversationFileManifest(output: string): ConversationFileManifest {
  if (output.length > RUNTIME_FILE_OUTPUT_MAX) throw unavailable()
  let parsed: unknown

  try {
    parsed = JSON.parse(output)
  } catch {
    throw unavailable()
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw unavailable()
  const result = parsed as Record<string, unknown>

  if (typeof result.error === 'string') {
    if (result.error === 'file_changed')
      throw new AppError(409, 'file_changed', 'A file changed while its manifest was built.')
    parseRuntimeFile(output)
    throw unavailable()
  }
  const { files, count, bytes, skipped, overLimit } = result

  if (!Array.isArray(files) || files.length > MANIFEST_MAX_FILES) throw unavailable()
  if (!Number.isSafeInteger(count) || (count as number) < 0) throw unavailable()
  if (!Number.isSafeInteger(bytes) || (bytes as number) < 0) throw unavailable()
  if (!Number.isSafeInteger(skipped) || (skipped as number) < 0) throw unavailable()
  const limit =
    overLimit === undefined ? undefined : OVER_LIMIT_REASONS.find((reason) => reason === overLimit)

  if (overLimit !== undefined && !limit) throw unavailable()
  if (limit && files.length !== 0) throw unavailable()

  const seen = new Set<string>()
  const entries: ConversationFileEntry[] = []
  let total = 0

  for (const entry of files) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw unavailable()
    const { area, path, size, sha256 } = entry as Record<string, unknown>

    if (area !== 'home' && area !== 'imported') throw unavailable()
    if (!isSafeConversationRelativePath(path)) throw unavailable()
    if (
      !Number.isSafeInteger(size) ||
      (size as number) < 0 ||
      (size as number) > MANIFEST_MAX_FILE_BYTES
    )
      throw unavailable()
    if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) throw unavailable()
    const key = `${area}/${path}`

    if (seen.has(key)) throw unavailable()
    seen.add(key)
    total += size as number
    entries.push({ area, path, size: size as number, sha256 })
  }
  if (
    !limit &&
    ((count as number) !== entries.length ||
      (bytes as number) !== total ||
      total > MANIFEST_MAX_TOTAL_BYTES)
  )
    throw unavailable()

  return {
    files: entries,
    count: count as number,
    bytes: bytes as number,
    skipped: skipped as number,
    ...(limit ? { overLimit: limit } : {}),
  }
}
