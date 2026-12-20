import { readUniqueMcpMessages } from '@/mexerica/connection-policy-mcp'

import { createDirectedCards } from './directed-card'

export const CATALOG_APPROVAL_ROUTE = 'catalog-approval'
export const APPROVAL_BODY_LIMIT = 1024
export const catalogCards = createDirectedCards()

type Actor = Parameters<typeof catalogCards.read>[0]

const cardsHeaders = { 'Cache-Control': 'no-store' }
const ANSWER_KEYS = ['version', 'waitId', 'nonce', 'option']

export async function serveDirectedCard(
  actor: Actor,
  method: string,
  v1: boolean,
  body: () => Promise<Uint8Array>,
  channel = catalogCards,
) {
  if (!actor.signInId || !v1) return new Response(null, { status: 403, headers: cardsHeaders })
  if (method === 'GET') {
    const card = channel.read(actor)

    return card
      ? Response.json({ card }, { headers: cardsHeaders })
      : new Response(null, { status: 204, headers: cardsHeaders })
  }
  if (method !== 'POST')
    return new Response(null, { status: 405, headers: { ...cardsHeaders, Allow: 'GET, POST' } })
  const parsed = readUniqueMcpMessages(await body())
  const message = parsed && !parsed.batch ? parsed.messages[0] : undefined

  if (!message || typeof message !== 'object' || Array.isArray(message))
    return new Response(null, { status: 400, headers: cardsHeaders })
  const fields = Object.keys(message)

  if (fields.length !== ANSWER_KEYS.length || fields.some((key) => !ANSWER_KEYS.includes(key)))
    return new Response(null, { status: 400, headers: cardsHeaders })

  return new Response(null, {
    status: (await channel.answer(actor, message)) ? 204 : 409,
    headers: cardsHeaders,
  })
}
