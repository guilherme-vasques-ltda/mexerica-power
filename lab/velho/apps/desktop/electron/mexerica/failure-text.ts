import { accountGone } from '../account-request.ts'
import { AtlasHttpError } from '../agent/http.ts'
import { buildAtlasError } from '../atlas/error.ts'
import { AccountChangedError } from '../auth-session.ts'

/**
 * The message of a failed request for an answer that carries its status as data. The server's own
 * words stay. A failure no server put in words gets a code, which gives it a text in the app's
 * language. Only the end of the account aborts a request here (a timeout has its own name), and for
 * that the window stays quiet.
 */
export function failureText(error: unknown, label: string): string {
  // A proxy in front of a stopped server answers a page, with no code.
  if (error instanceof AtlasHttpError && (error.code || error.status < 500)) return error.message
  const own = String(error)

  if (accountGone(error) || own.startsWith('AbortError')) return String(new AccountChangedError())
  // As `backendFailure` words it, or the time running out halfway through an answer.
  const lost = error instanceof AtlasHttpError || /backend request failed|^TimeoutError/u.test(own)

  return buildAtlasError(label, lost ? 'server_unreachable' : 'request_failed').message
}
