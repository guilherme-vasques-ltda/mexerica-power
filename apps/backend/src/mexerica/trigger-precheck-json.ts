// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash } from 'node:crypto'

export const precheckJsonFieldPattern = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/u
export const invalidPrecheckReading =
  'Could not read the selected field from the public JSON source'

/** Read a single own, top-level scalar without returning source text or values. */
export function hashPrecheckField(chunks: Uint8Array[], field: string): string {
  let document: unknown

  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))

    document = JSON.parse(text)
  } catch {
    throw new Error(invalidPrecheckReading)
  }
  if (
    !document ||
    typeof document !== 'object' ||
    Array.isArray(document) ||
    !Object.hasOwn(document, field)
  )
    throw new Error(invalidPrecheckReading)
  const value = (document as Record<string, unknown>)[field]

  if (
    typeof value !== 'string' &&
    typeof value !== 'boolean' &&
    !(
      typeof value === 'number' &&
      Number.isFinite(value) &&
      (!Number.isInteger(value) || Number.isSafeInteger(value))
    ) &&
    value !== null
  )
    throw new Error(invalidPrecheckReading)

  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

const MAX_ERROR_LENGTH = 240

/** Redacts URLs, tokens and control characters before storing `precheckState.lastError`. */
export function sanitizePrecheckError(error: unknown): string {
  let raw = ''

  if (error instanceof Error) raw = error.message
  else if (typeof error === 'string') raw = error

  const redacted = raw
    .replace(/\b(?:https?|ftp):\/\/\S+/giu, '[redacted-url]')
    .replace(/\b(?:bearer|basic)\s+[a-z0-9._~+/-]+=*/giu, '[redacted-credential]')
    .replace(
      /\b(token|api[_-]?key|secret|password|passwd|auth|authorization|key)\s*[:=]\s*\S+/giu,
      '$1=[redacted]',
    )
    .replace(/[\r\n\t]+/gu, ' ')
    .replace(/\p{Cc}+/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, MAX_ERROR_LENGTH)
    .trimEnd()

  return redacted || 'Precheck request failed'
}
