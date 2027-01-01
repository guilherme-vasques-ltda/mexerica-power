// A sign-out the server has not heard of yet. The cookie is out of the page's reach, so this note
// keeps the browser signed out, across reloads and tabs, until the server ends the session.
import { passGate } from './gate.ts'

const NOTE = 'mexerica-signed-out'
const RETRY_MS = 5_000

/** The same note, for a browser with no room left to keep it. */
let leaving = false

export const signedOut = () => leaving || localStorage.getItem(NOTE) !== null
export function noteSignOut() {
  leaving = true
  try {
    localStorage.setItem(NOTE, '1')
  } catch {
    // This page still ends the session; only a reload before that forgets it.
  }
}

/** Another tab signed out. */
export const onSignOutElsewhere = (left: () => void) =>
  window.addEventListener('storage', ({ key, newValue }) => {
    if (key === NOTE && newValue !== null) left()
  })

/**
 * Ends the session that was left; throws while the server cannot be told. One tab at a time, and
 * every call of the page waits for it, so it never ends the session of a later sign-in.
 */
export const endLeftSession = () =>
  navigator.locks.request(NOTE, async () => {
    if (!signedOut()) return
    const answer = await fetch('/api/auth/sessions/current', {
      method: 'DELETE',
      headers: { 'x-mexerica-web': '1' },
      credentials: 'same-origin',
      redirect: 'manual',
      // The page reloads right after a sign-out.
      keepalive: true,
      signal: AbortSignal.timeout(10_000),
    })

    passGate(answer)
    if (!answer.ok) throw new TypeError('Failed to fetch')
    leaving = false
    localStorage.removeItem(NOTE)
  })

/** Insists until the server knows, also when nobody touches the page. */
export function finishSignOut() {
  void endLeftSession().catch(() => setTimeout(finishSignOut, RETRY_MS))
}
