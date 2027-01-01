// The sources this server knows. Each one registers itself here; one that is not registered, or
// has no credentials, is listed as unavailable and nothing of it shows.
import type { InboxProvider, InboxSource } from './types'

const registered = new Map<InboxSource, InboxProvider>()

export function registerInboxProvider(provider: InboxProvider): () => void {
  registered.set(provider.source, provider)

  return () => {
    registered.delete(provider.source)
  }
}

export const providerOf = (source: InboxSource) => registered.get(source)
