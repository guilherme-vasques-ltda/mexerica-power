import { expect, test } from 'bun:test'

import { createDirectedCards } from './directed-card'
import { serveDirectedCard } from './directed-card-http'

const actor = { teamId: 'fixture-team', sessionId: 'fixture-chat', actorId: 'fixture-actor' }
const authorized = { ...actor, signInId: 'fixture-signin' }
const card = {
  version: 1 as const,
  nonce: 'mock-v1-presentation',
  waitId: 'mock-wait',
  server: 'Library',
  tool: 'lookup',
  arguments: { query: 'book' },
  afterRead: true,
}

test('only a proven client on the initiating sign-in can fetch or decide a card', async () => {
  const channel = createDirectedCards()
  const pending = channel.present(authorized, card, (answer) => Promise.resolve(answer.option))

  try {
    expect(channel.read(actor)).toBeUndefined()
    expect(channel.read({ ...authorized, signInId: 'different-device' })).toBeUndefined()
    expect(channel.read({ ...authorized, actorId: 'different-actor' })).toBeUndefined()
    expect(channel.read({ ...authorized, teamId: 'different-team' })).toBeUndefined()
    expect(channel.read(authorized)).toEqual(card)
    expect(await channel.answer(authorized, { ...card, option: 'allow', nonce: card.waitId })).toBe(
      false,
    )
    expect(await channel.answer(authorized, { ...card, option: 'reject' })).toBe(true)
    expect(await pending.result).toBe('reject')
    expect(await channel.answer(authorized, { ...card, option: 'allow' })).toBe(false)
    expect(channel.read(authorized)).toBeUndefined()
  } finally {
    pending.cancel()
  }
})

test('cancellation during proof consumption never releases an allowance', async () => {
  const channel = createDirectedCards()
  const pending = channel.present(authorized, card, async () => {
    await Promise.resolve()
    pending.cancel()

    return 'allow'
  })

  expect(await channel.answer(authorized, { ...card, option: 'allow' })).toBe(false)
  expect(await pending.result).toBeUndefined()
})

test('a spent but stale approval closes the card without approving', async () => {
  const channel = createDirectedCards()
  const pending = channel.present(authorized, card, () => Promise.resolve('stale'))

  try {
    expect(await channel.answer(authorized, { ...card, option: 'allow' })).toBe(false)
    expect(channel.read(authorized)).toBeUndefined()
    expect(await pending.result).toBeUndefined()
  } finally {
    pending.cancel()
  }
})

test('the directed HTTP channel keeps legacy readers out and rejects duplicate decisions', async () => {
  const channel = createDirectedCards()
  const waiting = channel.present(authorized, card, (answer) => Promise.resolve(answer.option))
  const bytes =
    (text = '') =>
    () =>
      Promise.resolve(new TextEncoder().encode(text))

  try {
    const old = await serveDirectedCard(authorized, 'GET', false, bytes(), channel)
    const other = await serveDirectedCard(
      { ...authorized, signInId: 'other' },
      'GET',
      true,
      bytes(),
      channel,
    )
    const capable = await serveDirectedCard(authorized, 'GET', true, bytes(), channel)

    expect(old.status).toBe(403)
    expect(other.status).toBe(204)
    expect(capable.headers.get('cache-control')).toBe('no-store')
    expect(await capable.json()).toEqual({ card })
    const invalid = await serveDirectedCard(
      authorized,
      'POST',
      true,
      bytes(
        `{"version":1,"waitId":"${card.waitId}","nonce":"${card.nonce}","option":"reject","option":"allow"}`,
      ),
      channel,
    )

    expect(invalid.status).toBe(400)
    const valid = await serveDirectedCard(
      authorized,
      'POST',
      true,
      bytes(
        JSON.stringify({ version: 1, waitId: card.waitId, nonce: card.nonce, option: 'reject' }),
      ),
      channel,
    )

    expect(valid.status).toBe(204)
    expect(await waiting.result).toBe('reject')
  } finally {
    waiting.cancel()
  }
})
