import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'
import { deleteAllPersonalCredentials } from '@/lib/personal-credentials'

import { RESEARCH_TEAM_DATA } from '../team-data/research-data'

import { correctionAttempts, correctionStore } from './correction-store'
import { pinPageReading, readPinnedPage } from './pinned-page'
import { answered, researchDeps } from './test-doubles'
import {
  eraseAccountResearch,
  mongoResearchChoiceStore,
  mongoResearchKeyStore,
  mongoResearchUsageStore,
  NO_RESEARCH,
  researchChoiceCollection,
  researchKeyCollection,
  researchTurnCollection,
  researchUsageCollection,
} from './store'

const id = () => new ObjectId().toHexString()
const [maker, other, leaving] = [id(), id(), id()]
const bot = (userId = maker) => ({ teamId: id(), sessionId: `bot-${crypto.randomUUID()}`, userId })
const turn = () => ({ sessionId: 'chat', turnKey: crypto.randomUUID() })
const day = '2026-12-21'
const choices = mongoResearchChoiceStore(() => Promise.resolve(false))
const usage = mongoResearchUsageStore()

describe.skipIf(!process.env.TEST_MONGODB_URI)('research with MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await Promise.all([maker, other, leaving].map(eraseAccountResearch))
    await closeDb()
  })

  test('nothing is in use until picked, and each change is seen, a change back too', async () => {
    expect(await choices.read(maker)).toEqual(NO_RESEARCH)
    await choices.setActive(maker, 'exa')
    const first = await choices.read(maker)

    expect(first.active).toBe('exa')
    await choices.setActive(maker, 'exa')
    expect((await choices.read(maker)).revision).toBe(first.revision)
    await choices.setActive(maker, 'firecrawl')
    await choices.setActive(maker, 'exa')
    const back = await choices.read(maker)

    expect(back.active).toBe('exa')
    expect(back.revision).not.toBe(first.revision)
    await choices.clearActive(maker, 'firecrawl')
    expect((await choices.read(maker)).active).toBe('exa')
    await choices.clearActive(maker, 'exa')
    expect((await choices.read(maker)).active).toBeNull()
    expect(await choices.read(other)).toEqual(NO_RESEARCH)
  })

  test('Bots are let into each service apart, without picking one', async () => {
    await choices.allowBot(other, 'exa', 'a', true)
    await choices.allowBot(other, 'exa', 'a', true)
    await choices.allowBot(other, 'exa', 'b', true)
    await choices.allowBot(other, 'firecrawl', 'b', true)
    const before = await choices.read(other)

    await choices.allowBot(other, 'exa', 'b', false)

    expect(await choices.read(other)).toEqual({
      active: null,
      revision: '',
      grantRevision: expect.any(String),
      bots: { exa: ['a'], firecrawl: ['b'] },
    })
    expect((await choices.read(other)).grantRevision).not.toBe(before.grantRevision)
  })

  test('a turn keeps its first choice and its limit, with calls at once', async () => {
    const [mine, now] = [bot(), turn()]
    const taken = await Promise.all(
      Array.from({ length: 6 }, () => usage.admit(mine, now, 'r1', 4)),
    )

    expect(taken.filter((result) => result === 'ok')).toHaveLength(4)
    expect(taken.filter((result) => result === 'limit')).toHaveLength(2)
    expect(await usage.admit(mine, now, 'r2', 4)).toBe('changed')
    expect(await usage.admit(mine, turn(), 'r2', 4)).toBe('ok')
  })

  test('a day stops at its limit, and a call given back can be taken again', async () => {
    const mine = bot()
    const taken = await Promise.all(Array.from({ length: 5 }, () => usage.reserve(mine, day, 3)))

    expect(taken.filter(Boolean)).toHaveLength(3)
    await usage.release(mine, day)
    expect(await usage.reserve(mine, day, 3)).toBe(true)
    expect(await usage.reserve(mine, day, 3)).toBe(false)
    expect(await usage.reserve(bot(), day, 3)).toBe(true)
  })

  test('asking to delete the account removes the key and the choice at once', async () => {
    const [asking, at] = [id(), new Date()]

    for (const userId of [asking, maker])
      await mongoResearchKeyStore().put({
        userId,
        provider: 'exa',
        secret: { v: 1, alg: 'A256GCM', keyId: 't', iv: '', authTag: '', ciphertext: 'x' },
        revision: 'r',
        last4: '6789',
        status: 'ok',
        checkedAt: at,
        updatedAt: at,
      })
    await choices.setActive(asking, 'exa')
    await deleteAllPersonalCredentials(asking)

    expect(await mongoResearchKeyStore().list(asking)).toEqual([])
    expect(await choices.read(asking)).toEqual(NO_RESEARCH)
    expect(await mongoResearchKeyStore().list(maker)).toHaveLength(1)
  })

  test('Mongo preserves research access with an absent grant revision and closes it after revocation', async () => {
    const agent = bot(leaving)
    const { choices, deps, state, calls } = researchDeps()
    const url = 'https://example.test/returns'
    const store = correctionStore()

    await choices.setActive(agent.userId, 'exa')
    await choices.allowBot(agent.userId, 'exa', agent.sessionId, true)
    const pin = await pinPageReading(deps, agent, url)
    const _id = `grant-${crypto.randomUUID()}`

    if (!pin) throw new Error('Could not pin research')
    await store.create({
      _id,
      userId: agent.userId,
      teamId: agent.teamId,
      botId: agent.sessionId,
      document: { id: id(), version: 1, sequence: 1 },
      claimDigest: 'fixture',
      pin,
      first: { startedAt: new Date() },
      expiresAt: new Date(Date.now() + 60_000),
    })
    expect((await store.get(_id))?.pin.access.grantRevision).toBeUndefined()
    // Older attempts stored the optional field as BSON null.
    await correctionAttempts().updateOne({ _id }, { $set: { 'pin.access.grantRevision': null } })
    const stored = await store.get(_id)

    if (!stored) throw new Error('Could not load research pin')
    const read = () => readPinnedPage(deps, agent, turn(), stored.pin, () => Promise.resolve(true))

    state.answer = () => answered({ results: [{ url, text: 'The returns window is 15 days.' }] })
    expect(await read()).toMatchObject({ status: 'read', calls: 1 })
    await choices.allowBot(agent.userId, 'exa', agent.sessionId, false)
    await choices.allowBot(agent.userId, 'exa', agent.sessionId, true)
    expect(await read()).toMatchObject({ status: 'unavailable', calls: 0 })
    expect(calls).toHaveLength(1)
  })

  test('only one replica can reserve each correction reading', async () => {
    const agent = bot(leaving)
    const store = correctionStore()
    const first = { startedAt: new Date() }
    const row = {
      _id: `check-${crypto.randomUUID()}`,
      userId: leaving,
      teamId: agent.teamId,
      botId: agent.sessionId,
      document: { id: id(), version: 1, sequence: 1 },
      claimDigest: 'fixture-digest',
      pin: {
        url: 'https://example.test/source',
        bot: agent,
        access: { service: 'exa' as const, revision: 'r', keyRevision: 'k' },
      },
      first,
      expiresAt: new Date(Date.now() + 60_000),
    }

    const starts = await Promise.all([store.create(row), store.create(row), store.create(row)])

    expect(starts.filter(Boolean)).toHaveLength(1)
    expect(await store.takeSecond(row._id, 'early', new Date())).toBe(false)
    await store.finish(row._id, 'first', {
      status: 'contradiction',
      excerpt: 'The deadline for returns is 15 days.',
      calls: 1,
      checkedAt: new Date().toISOString(),
    })
    const options = await Promise.all(
      ['one', 'two', 'three'].map((claim) => store.takeSecond(row._id, claim, new Date())),
    )

    expect(options.filter(Boolean)).toHaveLength(1)
    expect((await store.get(row._id))?.second).toBeDefined()
    await eraseAccountResearch(leaving)
    expect(await correctionAttempts().countDocuments({ userId: leaving })).toBe(0)
  })

  test('a deleted account keeps nothing, not even a choice saved during the request', async () => {
    const mine = bot(leaving)
    const at = new Date()

    await mongoResearchKeyStore().put({
      userId: leaving,
      provider: 'exa',
      secret: { v: 1, alg: 'A256GCM', keyId: 't', iv: '', authTag: '', ciphertext: 'x' },
      revision: 'r',
      last4: '6789',
      status: 'ok',
      checkedAt: at,
      updatedAt: at,
    })
    await choices.setActive(leaving, 'exa')
    await usage.admit(mine, turn(), 'r', 3)
    await usage.reserve(mine, day, 3)
    for (const { eraseAccount } of RESEARCH_TEAM_DATA) await eraseAccount?.(leaving)
    const left = async () =>
      Promise.all([
        researchKeyCollection().countDocuments({ userId: new ObjectId(leaving) }),
        researchChoiceCollection().countDocuments({ _id: leaving }),
        researchTurnCollection().countDocuments({ payerUserId: leaving }),
        researchUsageCollection().countDocuments({ payerUserId: leaving }),
      ])

    expect(await left()).toEqual([0, 0, 0, 0])
    const late = mongoResearchChoiceStore(() => Promise.resolve(true)).setActive(leaving, 'exa')

    expect(await late.catch((error: { code?: string }) => error.code)).toBe(
      'account_deletion_pending',
    )
    expect(await left()).toEqual([0, 0, 0, 0])
  })
})
