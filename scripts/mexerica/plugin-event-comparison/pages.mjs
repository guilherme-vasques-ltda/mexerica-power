// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export async function readPages(request, field) {
  const items = []
  const tokens = new Set()
  let page = await request()

  for (;;) {
    items.push(...(page[field] ?? []))
    const token = page.nextPageToken

    if (!token) return { items, last: page }
    if (tokens.has(token)) throw new Error('Provider repeated a page token')
    tokens.add(token)
    page = await request(token)
  }
}

export class ProviderError extends Error {
  constructor(status) {
    super(`Provider returned ${status}`)
    this.status = status
  }
}

export function eventRecord({ kind, account, scope, id, observedAt, deliveryId }) {
  return { kind, account, scope, id, observedAt, deliveryId }
}
