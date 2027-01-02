// While the account has not accepted the current Terms and Privacy Policy, the backend refuses
// every request that says this app can show them. After the first refusal the app stops asking:
// what already runs keeps its timers, but nothing goes out until the acceptance is on record.

import { normalizedApi } from '../auth/accounts.ts'
import { authSession } from '../auth-session.ts'

export const LEGAL_CONSENT_REQUIRED = 'legal_consent_required'

type Account = { readonly api: string; readonly token: string }

let held: (Account & { readonly message: string }) | null = null
const listeners = new Set<(held: boolean) => void>()

// The session keeps the backend as it was typed and the saved sign-in keeps `normalizedApi` of it.
const same = (a: Account, b: { api: string; token: string | null }) =>
  a.token === b.token && normalizedApi(a.api) === normalizedApi(b.api)

// The routes the backend answers without the acceptance (enforceLegalConsent in core.ts).
function answeredAnyway(route: string): boolean {
  const [path] = route.split('?')

  return (
    path.startsWith('/auth/') ||
    path.startsWith('/push/devices') ||
    /\/(abort|cancel|cancel-runtime)$/.test(path)
  )
}

/** The backend's refusal to repeat without asking it again, or null when the request may go out. */
export function legalConsentRefusal(account: Account, route: string): string | null {
  return held && same(held, account) && !answeredAnyway(route) ? held.message : null
}

/** The backend refused this account for the missing acceptance. */
export function holdForLegalConsent(account: Account, message: string): void {
  if (held && same(held, account)) return
  // A late answer for an account no longer in use holds nothing.
  if (authSession.settled() && !same(account, authSession.context())) return
  held = { api: account.api, token: account.token, message }
  for (const listener of listeners) listener(true)
}

/** The account has nothing left to accept, here or on another device. */
export function releaseLegalConsent(account: Account): void {
  if (!held || !same(held, account)) return
  held = null
  for (const listener of listeners) listener(false)
}

/** Hears when requests stop and when they may go out again. */
export function onLegalConsentHold(listener: (held: boolean) => void): () => void {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

authSession.subscribe((next) => {
  if (!held || same(held, next)) return
  held = null
  for (const listener of listeners) listener(false)
})
