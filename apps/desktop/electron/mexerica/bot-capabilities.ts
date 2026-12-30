// What the server supports. Several features ask it in the same moment while the app opens, so
// they share the answer on its way. The next one to ask reads again: a write that depends on it
// must not follow an answer from before the server changed.
export const BOT_CAPABILITIES_ROUTE = '/agent/bots/capabilities'

// By the account's own signal, so an answer never reaches another account.
const reads = new WeakMap<AbortSignal, Promise<unknown>>()

export function sharedBotCapabilities<T>(account: AbortSignal, ask: () => Promise<T>): Promise<T> {
  const onItsWay = reads.get(account)

  if (onItsWay) return onItsWay as Promise<T>
  const answer = ask().finally(() => reads.delete(account))

  reads.set(account, answer)

  return answer
}
