import type { Query, QueryClient, QueryFilters, QueryKey } from '@tanstack/react-query'

// How long a joined read may go without landing: nothing else gives up on a dead connection.
const HUNG_MS = 10_000
const queued = new WeakMap<Query, Promise<void>>()

/**
 * Reads the matching queries again. One already reading may predate what changed, so it is joined,
 * not cancelled (a burst would cancel every read), and read once more after it lands, `landed`
 * being told in between. Each query queues on its own, so a slow one never holds back another.
 * A joined read that hangs is replaced, after twice as long each time so a slow link can finish.
 */
export function readAgain(
  client: QueryClient,
  filters: QueryFilters,
  landed?: (queryKey: QueryKey) => void,
): Promise<unknown> {
  const readOne = (query: Query): Promise<void> => {
    const { queryKey } = query
    const read = (cancelRefetch: boolean) =>
      client.invalidateQueries({ queryKey, exact: true }, { cancelRefetch })

    if (query.state.fetchStatus !== 'fetching') return read(false)
    let hung: ReturnType<typeof setTimeout>
    const replaceAfter = (ms: number) => {
      hung = setTimeout(() => {
        void read(true)
        replaceAfter(ms * 2)
      }, ms)
    }
    const settled = () => {
      clearTimeout(hung)
      queued.delete(query)
      landed?.(queryKey)

      return read(false)
    }

    replaceAfter(HUNG_MS)
    // Joins the read under way, on screen or not; a failure is for whoever shows the query.
    const last = query.fetch().then(settled, settled)

    queued.set(query, last)

    return last
  }

  return Promise.all(
    client
      .getQueryCache()
      .findAll(filters)
      .map((query) => queued.get(query) ?? readOne(query)),
  )
}
