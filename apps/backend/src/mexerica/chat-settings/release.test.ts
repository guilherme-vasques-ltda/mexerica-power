import { expect, test } from 'bun:test'

import { releaseSettingsCard } from './release'
import { memoryProposalStore } from './test-doubles'

const now = new Date('2026-12-05T12:00:00Z')

async function proposal(store: ReturnType<typeof memoryProposalStore>) {
  const created = await store.create(
    {
      teamId: 't1',
      sessionId: 'conv-1',
      forUserId: 'u1',
      setting: 'bot.name',
      botId: 'bot-1',
      lock: 't1|bot.name|bot-1',
      targetName: 'Writer',
      before: 'Old name',
      beforeDisplay: 'Old name',
      after: 'New name',
      afterDisplay: 'New name',
    },
    now,
    60_000,
  )

  return created._id.toHexString()
}

const card = (proposalId: string) => ({ id: 'card-1', mexericaSettings: { proposalId } })
const by = { userId: 'u1', requestId: 'card-1' }

test('a card closed without its decision takes the proposal down first: it never runs after', async () => {
  const store = memoryProposalStore()
  const id = await proposal(store)

  expect(await releaseSettingsCard(card(id), store, now)).toBe(true)
  expect(store.rows.get(id)).toMatchObject({
    status: 'refused',
    result: { code: 'answered_without_card' },
  })
  expect(await store.claim(id, by, 'executing', now)).toBeNull()
})

test('while an authorized change runs, its card cannot be closed by another answer', async () => {
  const store = memoryProposalStore()
  const id = await proposal(store)

  await store.claim(id, by, 'executing', now)

  expect(await releaseSettingsCard(card(id), store, now)).toBe(false)
  expect(store.rows.get(id)?.status).toBe('executing')
})

test('any other card closes as before', async () => {
  const store = memoryProposalStore()

  expect(await releaseSettingsCard({ id: 'card-2', options: ['a'] }, store, now)).toBe(true)
  expect(await releaseSettingsCard(card('6b140ad20bb2753991bd2a6e'), store, now)).toBe(true)
})

test('a decided card stays the server’s while its result is told to the Bot', async () => {
  const store = memoryProposalStore()
  const id = await proposal(store)

  await store.claim(id, by, 'executing', now)
  await store.finish(id, 'done', { status: 200 }, now)

  expect(await releaseSettingsCard(card(id), store, new Date(now.getTime() + 1000))).toBe(false)
  expect(await releaseSettingsCard(card(id), store, new Date(now.getTime() + 61_000))).toBe(true)
  expect(store.rows.get(id)?.status).toBe('done')
})

test('a card the person refused stays the server’s while that is told to the Bot', async () => {
  const store = memoryProposalStore()
  const id = await proposal(store)

  await store.claim(id, by, 'refused', now)

  expect(await releaseSettingsCard(card(id), store, new Date(now.getTime() + 1000))).toBe(false)
  expect(await releaseSettingsCard(card(id), store, new Date(now.getTime() + 61_000))).toBe(true)
})

test('a run its server never finished gives the card back after the lease', async () => {
  const store = memoryProposalStore()
  const id = await proposal(store)

  await store.claim(id, by, 'executing', now)

  expect(await releaseSettingsCard(card(id), store, new Date(now.getTime() + 60_000))).toBe(false)
  expect(await releaseSettingsCard(card(id), store, new Date(now.getTime() + 16 * 60_000))).toBe(
    true,
  )
})
