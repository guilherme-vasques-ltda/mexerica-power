// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

// The value Grok needs is shown once, right after connecting. It lives only in this window's
// memory, from the moment it is created until the connection page that shows it closes.
const fresh = new Map<string, string>()

export function keepFreshCredential(channel: string, credential: string) {
  fresh.set(channel, credential)
}
export const freshCredential = (channel: string) => fresh.get(channel)
export function forgetFreshCredential(channel: string) {
  fresh.delete(channel)
}
