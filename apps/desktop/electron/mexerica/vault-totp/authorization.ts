// The local authorization of one one-time code fill (MEP-804): an opaque, random token that
// never leaves the main process, bound to everything the person approved. It is spent on its
// first use, matching or not, and lasts 60 seconds at most.
import { randomBytes } from 'node:crypto'

export const AUTHORIZATION_TTL_MS = 60_000

export type FillBinding = {
  userId: string
  /** The turn that asked. */
  requester: string
  session: string
  team: string
  deviceId: string
  item: string
  revision: number
  tab: number
  /** The protected page's document, so a navigation or another page cannot use it. */
  document: string
  origin: string
}

const KEYS: readonly (keyof FillBinding)[] = [
  'userId',
  'requester',
  'session',
  'team',
  'deviceId',
  'item',
  'revision',
  'tab',
  'document',
  'origin',
]

export function createAuthorizations({ now = Date.now }: { now?: () => number } = {}) {
  const issued = new Map<string, { binding: FillBinding; expires: number }>()
  const busyTabs = new Set<number>()
  const spent = new Set<string>()

  return {
    issue(binding: FillBinding): string {
      const token = randomBytes(16).toString('base64url')

      issued.set(token, { binding: { ...binding }, expires: now() + AUTHORIZATION_TTL_MS })

      return token
    },

    /** True once, for the exact binding before it expires; the token is gone either way. */
    consume(token: string, binding: FillBinding): boolean {
      const found = issued.get(token)

      issued.delete(token)

      return (
        found !== undefined &&
        now() < found.expires &&
        KEYS.every((key) => found.binding[key] === binding[key])
      )
    },

    /** Revokes the tokens whose binding matches: a navigation, a cancel, a disconnect. */
    revoke(match: (binding: FillBinding) => boolean): void {
      for (const [token, { binding }] of issued) if (match(binding)) issued.delete(token)
    },

    /** Sign-out or account change: nothing issued before survives. */
    revokeAll(): void {
      issued.clear()
    },

    /** Holds a tab for one operation; null while another one runs there. */
    claimTab(tab: number): (() => void) | null {
      if (busyTabs.has(tab)) return null
      busyTabs.add(tab)

      return () => busyTabs.delete(tab)
    },

    /** One fill per login and time step: a code is never entered twice. */
    spend(item: string, counter: bigint): boolean {
      const key = `${item}#${counter.toString()}`

      if (spent.has(key)) return false
      spent.add(key)

      return true
    },
  }
}

export type Authorizations = ReturnType<typeof createAuthorizations>
