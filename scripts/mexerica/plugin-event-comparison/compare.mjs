// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { eventRecord } from './pages.mjs'

const keyOf = ({ kind, account, scope, id }) => JSON.stringify([kind, account, scope, id])

/** Projects the event fields the Power retains, with account/scope and receipt time from its intake. */
export function composioRecord({ payload, account, scope, observedAt, deliveryId }) {
  const id = payload.event === 'gmail.new_message' ? payload.message_id : payload.event_id

  if (!id) throw new Error('Composio event is missing its provider id')

  return eventRecord({ kind: payload.event, account, scope, id, observedAt, deliveryId })
}

function byKey(events) {
  const known = new Set()
  const duplicates = []
  const groups = new Map()

  for (const event of events) {
    const key = keyOf(event)
    const delivery = JSON.stringify([key, event.deliveryId])

    if (known.has(delivery)) {
      duplicates.push(event)
      continue
    }
    known.add(delivery)
    const group = groups.get(key) ?? []

    group.push(event)
    groups.set(key, group)
  }

  return { groups, duplicates }
}

export function compareEvents(direct, composio, toleranceMs) {
  const a = byKey(direct)
  const b = byKey(composio)
  const matches = []
  const onlyDirect = []
  const onlyComposio = []

  for (const key of new Set([...a.groups.keys(), ...b.groups.keys()])) {
    const left = (a.groups.get(key) ?? []).sort((x, y) => x.observedAt - y.observedAt)
    const right = (b.groups.get(key) ?? []).sort((x, y) => x.observedAt - y.observedAt)

    // Within one account, rule and provider id, prefer the closest receipt to each direct event.
    for (const event of left) {
      let best = -1
      let distance = Number.POSITIVE_INFINITY

      for (const [index, reference] of right.entries()) {
        const candidate = Math.abs(event.observedAt - reference.observedAt)

        if (candidate < distance) {
          best = index
          distance = candidate
        }
      }
      if (best < 0) {
        onlyDirect.push(event)
        continue
      }
      const [reference] = right.splice(best, 1)

      matches.push({
        direct: event,
        composio: reference,
        deltaMs: event.observedAt - reference.observedAt,
        outsideTolerance: distance > toleranceMs,
      })
    }
    onlyComposio.push(...right)
  }

  return {
    matches,
    onlyDirect,
    onlyComposio,
    duplicateDirect: a.duplicates,
    duplicateComposio: b.duplicates,
  }
}
