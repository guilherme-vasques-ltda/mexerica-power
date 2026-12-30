// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { eventRecord, ProviderError, readPages } from './pages.mjs'

async function history(source, startHistoryId) {
  const { items, last } = await readPages(
    (pageToken) => source.history({ startHistoryId, pageToken, historyTypes: ['messageAdded'] }),
    'history',
  )

  if (!last.historyId) throw new Error('Gmail history response is missing its final cursor')
  const added = items.flatMap((entry) =>
    (entry.messagesAdded ?? []).map(({ message }) => message.id),
  )

  return { cursor: last.historyId, added }
}

async function baseline(source, checkpoint) {
  // The profile fences the scan. History after this cursor includes arrivals during the scan.
  const profile = await source.profile()

  if (!profile.historyId) throw new Error('Gmail profile is missing its history cursor')
  const { items } = await readPages((pageToken) => source.messages({ pageToken }), 'messages')
  const snapshot = new Set(items.map(({ id }) => id))
  const incremental = await history(source, profile.historyId)
  const recovered = []
  const unclassified = []

  if (checkpoint) {
    const covered = new Set(incremental.added)

    for (const id of snapshot) {
      if (checkpoint.known.has(id) || covered.has(id)) continue
      const message = await source.message(id)
      const receivedAt = Number(message.internalDate)

      if (Number.isFinite(receivedAt) && receivedAt >= checkpoint.observedAt) recovered.push(id)
      else unclassified.push(id)
    }
  }

  return {
    cursor: incremental.cursor,
    added: [...recovered, ...incremental.added],
    known: snapshot,
    recovery: { expired: Boolean(checkpoint), unclassified },
  }
}

async function changes(source, checkpoint) {
  if (!checkpoint) return baseline(source)
  try {
    return { ...(await history(source, checkpoint.cursor)), known: new Set(checkpoint.known) }
  } catch (error) {
    if (!(error instanceof ProviderError) || error.status !== 404) throw error

    return baseline(source, checkpoint)
  }
}

/** Produces the next checkpoint and all notices together. The caller commits them as one batch. */
export async function pollGmail(source, { account, subscriptions, observedAt, checkpoint }) {
  if (checkpoint && checkpoint.account !== account)
    throw new Error('Gmail checkpoint account differs')
  if (new Set(subscriptions.map(({ id }) => id)).size !== subscriptions.length)
    throw new Error('Gmail subscription IDs must be unique within the account')
  const { cursor, added, known, recovery } = await changes(source, checkpoint)
  const recorded = new Set(checkpoint?.recorded)
  const events = []

  for (const id of new Set(added)) {
    known.add(id)
    const matching = []

    for (const sub of subscriptions) {
      const deliveryId = JSON.stringify([account, id, sub.id])

      if (!recorded.has(deliveryId)) matching.push({ sub, deliveryId })
    }
    if (!matching.length) continue
    const message = await source.message(id)

    for (const { sub, deliveryId } of matching) {
      if (!sub.labelIds.every((label) => message.labelIds?.includes(label))) continue
      recorded.add(deliveryId)
      events.push(
        eventRecord({
          kind: 'gmail.new_message',
          account,
          scope: sub.id,
          id,
          observedAt,
          deliveryId,
        }),
      )
    }
  }

  return { checkpoint: { account, cursor, observedAt, known, recorded }, events, recovery }
}
