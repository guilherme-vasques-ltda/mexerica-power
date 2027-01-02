// Synthetic interaction study only. No plugin, account, browser bridge or network access.
const rows = [
  { id: 'A', due: 'today' },
  { id: 'B', due: 'late' },
  { id: 'C', due: 'later' },
]

/** Only the host owns the grant. The page chooses a fixed filter, never a tool or destination. */
export function createOrdersDemo() {
  let current = { account: 'example', person: 'owner', version: 1, allowed: true, shared: false }
  let reads = 0
  const permitted = () =>
    current.account === 'example' &&
    current.person === 'owner' &&
    current.version === 1 &&
    current.allowed &&
    !current.shared

  return {
    change: (patch) => {
      current = { ...current, ...patch }
    },
    reads: () => reads,
    async read(request, now, wait = () => Promise.resolve()) {
      if (
        !permitted() ||
        !request ||
        Object.keys(request).length !== 1 ||
        !['all', 'today', 'late'].includes(request.filter)
      )
        return null
      const grant = current
      const filter = request.filter

      reads++
      try {
        await wait()
      } catch {
        return null
      }
      if (grant !== current || !permitted()) return null

      return {
        source: 'Example orders',
        at: now(),
        rows: rows.filter((row) => filter === 'all' || row.due === filter).map((row) => row.id),
      }
    },
  }
}
