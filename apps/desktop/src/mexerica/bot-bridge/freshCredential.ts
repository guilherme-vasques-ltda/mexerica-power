// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

// The value Grok needs is shown once, right after connecting. It lives only in this window's
// memory, from the moment it is created until the connection page that shows it closes.
const fresh = new Map<string, { linkId: string; credential: string }>()

export function keepFreshCredential(channel: string, linkId: string, credential: string) {
  fresh.set(channel, { linkId, credential })
}
export function freshCredential(channel: string, linkId?: string) {
  const entry = fresh.get(channel)

  return !linkId || entry?.linkId === linkId ? entry?.credential : undefined
}
export function forgetFreshCredential(channel: string) {
  fresh.delete(channel)
}
