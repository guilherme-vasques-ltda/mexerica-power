const maxRecords = 200

/** In-memory proof for one authorized, private watcher of a scalar field. */
export function createTransitionProof({ watch, standing }) {
  const configuration = Object.freeze({ ...watch })
  const remembered = new Map()
  const deliveries = new Map()
  const { resource, keyField, field, target } = configuration
  const live = () => standing(configuration) === true
  let sequence = 0

  return {
    preview: () => (live() ? { resource, keyField, field, target } : { state: 'denied' }),

    observe({ complete, rows }) {
      if (!live()) return { state: 'denied' }
      if (complete !== true || !Array.isArray(rows) || rows.length > maxRecords)
        return { state: 'incomplete' }
      const snapshot = new Map()

      for (const row of rows) {
        const key = row?.[keyField]
        const value = row?.[field]

        if (
          !row ||
          !Object.hasOwn(row, keyField) ||
          !Object.hasOwn(row, field) ||
          typeof key !== 'string' ||
          !key.length ||
          snapshot.has(key) ||
          (value !== null &&
            typeof value !== 'string' &&
            typeof value !== 'boolean' &&
            !Number.isFinite(value))
        )
          return { state: 'invalid_snapshot' }

        snapshot.set(key, value)
      }
      const newKeys = [...snapshot.keys()].filter((key) => !remembered.has(key))

      if (remembered.size + newKeys.length > maxRecords) return { state: 'incomplete' }
      if (!snapshot.size) return { state: 'no_observations' }
      const baseline = remembered.size === 0
      const transitions = [...snapshot].filter(
        ([key, value]) => remembered.has(key) && remembered.get(key) !== target && value === target,
      )

      if (deliveries.size + transitions.length > maxRecords) return { state: 'incomplete' }
      const pending = transitions.map(([key]) => {
        const id = String(++sequence)

        deliveries.set(id, { key, state: 'queued' })

        return id
      })

      for (const [key, value] of snapshot) remembered.set(key, value)

      return { state: baseline ? 'baseline' : 'observed', pending }
    },

    async deliver(id, send) {
      if (!live()) return 'denied'
      const delivery = deliveries.get(id)

      if (!delivery) return 'missing'
      if (delivery.state !== 'queued') return delivery.state
      delivery.state = 'sending'
      try {
        delivery.state =
          (await send({ id, key: delivery.key, value: target })) === 'accepted'
            ? 'accepted'
            : 'uncertain'
      } catch {
        delivery.state = 'uncertain'
      }

      return delivery.state
    },
  }
}
