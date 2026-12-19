import { z } from 'zod'

import { MAX_URL_LENGTH } from './limits.mjs'

// Reject ASCII control characters (including CR, LF, TAB, NUL) in URLs.
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/
const WHITESPACE_RE = /\s/
const MAILTO_ADDRESS_RE = /^[^@\s/]+@[^@\s/]+\.[^@\s/]+$/
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const ISO_DATETIME_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/

function hasAuthorityAtSign(raw) {
  const afterScheme = raw.slice('https://'.length)
  const slashIdx = afterScheme.search(/[/?#]/)
  const authority = slashIdx === -1 ? afterScheme : afterScheme.slice(0, slashIdx)
  return authority.includes('@')
}

export function isSafeUrl(raw, options = {}) {
  const { allowMailto = true } = options
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_URL_LENGTH) {
    return false
  }
  if (CONTROL_CHAR_RE.test(raw) || WHITESPACE_RE.test(raw)) {
    return false
  }

  let parsed
  try {
    parsed = new URL(raw)
  } catch {
    return false
  }

  if (parsed.protocol === 'https:') {
    if (parsed.username !== '' || parsed.password !== '') {
      return false
    }
    if (!raw.toLowerCase().startsWith('https://') || hasAuthorityAtSign(raw)) {
      return false
    }
    return parsed.hostname.length > 0
  }

  if (allowMailto && parsed.protocol === 'mailto:') {
    if (parsed.username !== '' || parsed.password !== '') {
      return false
    }
    const recipients = parsed.pathname.split(',').filter(Boolean)
    return recipients.length > 0 && recipients.every((addr) => MAILTO_ADDRESS_RE.test(addr))
  }

  return false
}

export function isSafeHttpsUrl(raw) {
  return isSafeUrl(raw, { allowMailto: false })
}

export const safeUrlSchema = z
  .string()
  .min(1)
  .max(MAX_URL_LENGTH)
  .refine((value) => isSafeUrl(value), {
    message: 'URL must use https: or mailto: without credentials or control characters',
  })

export const safeHttpsUrlSchema = z
  .string()
  .min(1)
  .max(MAX_URL_LENGTH)
  .refine((value) => isSafeHttpsUrl(value), {
    message: 'URL must use https: without credentials or control characters',
  })

export function isIsoDateOrDateTime(raw) {
  if (typeof raw !== 'string') return false
  if (!ISO_DATE_RE.test(raw) && !ISO_DATETIME_RE.test(raw)) return false
  const timestamp = Date.parse(raw)
  return Number.isFinite(timestamp)
}

export const isoDateOrDateTimeSchema = z.string().min(10).max(40).refine(isIsoDateOrDateTime, {
  message: 'Expected an ISO 8601 date (YYYY-MM-DD) or timestamp',
})
