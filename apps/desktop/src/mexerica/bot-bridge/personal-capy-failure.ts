import { isAccountGone, isNetworkError, parseAtlasError } from '../../api/errors'

const sent = [
  'key_refused',
  'no_access',
  'captain_gone',
  'connection_changed',
  'rate_limited',
  'unreachable',
] as const

/** `unreachable` is Capy; `server_unreachable` is our own server, told apart here. */
export type Reason = (typeof sent)[number] | 'server_unreachable'

/** Undefined for an older server or an unknown reason: the generic screens stay. */
export function capyReason(error: unknown): Reason | undefined {
  if (isAccountGone(error)) return
  const { code, message, details } = parseAtlasError(error)

  if (code === 'server_unreachable') return code
  if (code) {
    const reason = (details as { reason?: unknown } | undefined)?.reason

    return sent.find((item) => item === reason)
  }
  // Our own server's rate limit is a 429 with an empty body.
  if (/HTTP 429\b/u.test(message)) return 'rate_limited'
  if (isNetworkError(error) || /HTTP 5\d\d\b|offline|timeout/iu.test(message))
    return 'server_unreachable'
}
