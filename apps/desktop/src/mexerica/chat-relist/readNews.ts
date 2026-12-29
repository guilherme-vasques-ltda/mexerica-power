import type { Query, QueryClient, QueryKey } from '@tanstack/react-query'

// A turn's end is several writes in a row: one read takes them all. And everyone in a chat hears
// of a post at once: their apps spread their reads out.
const soon = () => 100 + Math.random() * 400
// With `soon`, a little under the list's own 4 s poll, which every read puts off: in a busy team
// these reads take the poll's place instead of adding to it.
const GAP_MS = 3_300
// Hidden, the list polls every 10 s and only the notifications wait on it.
const HIDDEN_GAP_MS = 6_000

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const reading = new WeakMap<Query, { more: boolean }>()

/** Reads the lists on screen under `queryKey` again, soon: at most one read at a time, a gap apart. */
export async function readNews(client: QueryClient, queryKey: QueryKey) {
  await Promise.all(
    client
      .getQueryCache()
      .findAll({ queryKey, type: 'active' })
      .map((query) => readSoon(client, query)),
  )
}

async function readSoon(client: QueryClient, query: Query) {
  const under = reading.get(query)

  if (under) {
    under.more = true

    return
  }
  const state = { more: true }

  reading.set(query, state)
  while (state.more) {
    await sleep(soon())
    // One already under way may predate the news: it lands first.
    if (query.state.fetchStatus === 'fetching') await query.fetch().catch(() => undefined)
    state.more = false
    await client.refetchQueries(
      { queryKey: query.queryKey, exact: true, type: 'active' },
      { cancelRefetch: false },
    )
    await sleep(document.hidden ? HIDDEN_GAP_MS : GAP_MS)
  }
  reading.delete(query)
}
