import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'
import { authenticateToken, signInWithVerifiedEmail } from '@/lib/identity/auth'
import { createUserSession, userSessions } from '@/lib/identity/sessions'

import { blockAccount, unblockAccount } from '../account-block'
import { assertNotBlocked } from '../account-standing'
import { finishRemovedUse } from '../team-data/origin/removed-use'
import { eraseOriginData } from '../team-data/origin/run'

import { removalState, removeAccount } from './account-removal'
import { askConfirmation, confirmations, takeConfirmation } from './confirmations'
import { gestaoOperators, grantOperator } from './operators'
import { personActionOperations } from './person-actions'

import type { Asker } from './confirmations'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const tag = randomBytes(5).toString('hex')
const ORIGIN = 'https://panel.example.test'
const KEY = 'passkey-1'
const [owner, viewer, ana, bruno] = Array.from({ length: 4 }, () => new ObjectId()) as [
  ObjectId,
  ObjectId,
  ObjectId,
  ObjectId,
]
const all = [owner, viewer, ana, bruno]
const users = () => db().collection<Record<string, unknown>>('users')
const teams = () => db().collection<Record<string, unknown>>('teams')
const requests = () =>
  db().collection<{ _id: string } & Record<string, unknown>>('account_deletion_requests')
const email = (name: string) => `${name}.${tag}@example.test`
const asker: Asker = { userId: owner.toHexString(), sessionId: 's1', clientIp: '203.0.113.7' }
const signed = (ok = true) =>
  (() =>
    Promise.resolve({
      verified: ok,
      authenticationInfo: { userVerified: ok, newCounter: 0 },
    })) as never
const nothing = () => Promise.resolve()

async function reset() {
  const hex = all.map((id) => id.toHexString())

  await users().deleteMany({ _id: { $in: all } })
  await teams().deleteMany({ tag })
  await requests().deleteMany({ _id: { $in: hex } })
  await userSessions().deleteMany({ userId: { $in: hex } })
  await gestaoOperators().deleteMany({ userId: { $in: hex } })
  await confirmations().deleteMany({ operatorUserId: { $in: hex } })
  await db()
    .collection('mexerica_origin_erasure_jobs')
    .deleteMany({ identity: { $in: hex } })
}

describe.skipIf(!mongoEnabled)('acting on an account', () => {
  beforeAll(connectDb)
  beforeEach(async () => {
    await reset()
    const at = new Date('2026-01-01T00:00:00Z')
    const person = (_id: ObjectId, name: string, extra = {}) => ({
      _id,
      email: email(name),
      name,
      username: `${name}-${tag}`,
      avatarURL: '',
      language: 'pt-BR',
      createdAt: at,
      updatedAt: at,
      ...extra,
    })
    const mfa = { passkeys: [{ id: KEY, publicKey: 'AA', counter: 0 }] }

    await users().insertMany([
      person(owner, 'owner', { mfa }),
      person(viewer, 'viewer'),
      person(ana, 'ana'),
      person(bruno, 'bruno'),
    ])
    const expiresAt = new Date(Date.now() + 86_400_000)

    await grantOperator({
      userId: owner.toHexString(),
      role: 'owner',
      grantedBy: 'server',
      expiresAt,
    })
    await grantOperator({
      userId: viewer.toHexString(),
      role: 'viewer',
      grantedBy: 'server',
      expiresAt,
    })
  })
  afterAll(async () => {
    await reset()
    await closeDb()
  })

  const ask = (body: Record<string, unknown>) => {
    const operation = personActionOperations()['POST /v1/people/actions/ask']!

    return operation.run({
      body,
      now: new Date(),
      token: '',
      origin: ORIGIN,
      clientIp: asker.clientIp,
      decision: {
        ok: true,
        capabilities: ['people.act'],
        operator: { id: 'op', userId: asker.userId, role: 'owner' },
        session: { id: asker.sessionId, userId: asker.userId, passkeyAt: new Date() },
      },
      record: () => Promise.resolve(true),
    })
  }

  test('a block ends every session, refuses every way in, and spares other people', async () => {
    const id = ana.toHexString()
    const mine = await createUserSession(id)
    const theirs = await createUserSession(bruno.toHexString())

    expect(await authenticateToken(mine)).not.toBeNull()
    expect(await blockAccount(id)).toBe(true)
    expect(await blockAccount(id)).toBe(true)
    expect(await authenticateToken(mine)).toBeNull()
    expect(await authenticateToken(theirs)).not.toBeNull()
    await expect(signInWithVerifiedEmail(email('ana'))).rejects.toMatchObject({
      code: 'account_disabled',
    })
    await expect(assertNotBlocked(id)).rejects.toMatchObject({ code: 'account_disabled' })
    // One that slipped in while the block was being set is refused too.
    const late = await createUserSession(id)

    expect(await authenticateToken(late)).toBeNull()
    expect(await unblockAccount(id)).toBe(true)
    expect(await authenticateToken(late)).toBeNull()
    await assertNotBlocked(id)
  })

  test('the operator, another operator and the wrong address are never acted on', async () => {
    const code = async (body: Record<string, unknown>) => (await ask(body)).body

    expect(await code({ action: 'block', id: owner.toHexString(), email: email('owner') })).toEqual(
      {
        error: { code: 'own_account' },
      },
    )
    expect(
      await code({ action: 'delete', id: viewer.toHexString(), email: email('viewer') }),
    ).toEqual({ error: { code: 'operator_account' } })
    expect(await code({ action: 'delete', id: ana.toHexString(), email: email('bruno') })).toEqual({
      error: { code: 'wrong_person' },
    })
    expect(await code({ action: 'erase', id: ana.toHexString(), email: email('ana') })).toEqual({
      error: { code: 'invalid_action' },
    })
    expect(
      await code({ action: 'block', id: ana.toHexString(), email: email('ana') }),
    ).toMatchObject({ action: 'block', ticket: expect.any(String) })
  })

  test('a confirmation serves one change, once, from the same session and address', async () => {
    const id = ana.toHexString()
    const asked = async () => (await askConfirmation(asker, 'block', id))!.ticket
    const take = (who: Asker, ticket: string, ok = true) =>
      takeConfirmation(who, ticket, { id: KEY }, ORIGIN, new Date(), signed(ok))
    const ticket = await asked()

    expect(await take({ ...asker, sessionId: 's2' }, ticket)).toBeNull()
    expect(await take({ ...asker, clientIp: '203.0.113.8' }, ticket)).toBeNull()
    expect(await take(asker, ticket)).toEqual({ action: 'block', targetId: id })
    expect(await take(asker, ticket)).toBeNull()
    const refused = await asked()

    expect(await take(asker, refused, false)).toBeNull()
    expect(await take(asker, refused)).toBeNull()
    expect(
      await takeConfirmation(
        asker,
        await asked(),
        { id: KEY },
        ORIGIN,
        new Date(Date.now() + 121_000),
        signed(),
      ),
    ).toBeNull()
  })

  test('a deletion shuts the account at once; asked again it stays the same one', async () => {
    const id = ana.toHexString()
    const token = await createUserSession(id)

    expect(await removeAccount(id, new Date(), nothing)).toBe('started')
    expect(await authenticateToken(token)).toBeNull()
    const first = await removalState(id)

    expect(first).toMatchObject({ state: 'requested', erasedAt: null })
    expect(await removeAccount(id, new Date(Date.now() + 5000), nothing)).toBe('started')
    expect((await removalState(id))?.requestedAt).toBe(first!.requestedAt)
  })

  test('a cleanup that failed halfway is tried again until it ends', async () => {
    const id = ana.toHexString()
    const tried: string[] = []
    const failing = (userId: string) => {
      tried.push(userId)

      return Promise.reject(new Error('provider away'))
    }

    expect(await removeAccount(id, new Date(), nothing, failing)).toBe('started')
    expect(await requests().findOne({ _id: id })).toMatchObject({ cleanupPending: true })
    await finishRemovedUse(failing)
    expect(tried.filter((user) => user === id)).toHaveLength(2)
    expect(await requests().findOne({ _id: id })).toMatchObject({ cleanupPending: true })
    await finishRemovedUse(nothing)
    expect(await requests().findOne({ _id: id })).not.toHaveProperty('cleanupPending')
    await finishRemovedUse(failing)
    expect(tried.filter((user) => user === id)).toHaveLength(2)
  })

  test('someone who asked for their own deletion can still be blocked and unblocked', async () => {
    const id = ana.toHexString()
    const change = async (action: 'block' | 'unblock') => {
      const result = await personActionOperations({
        take: () => Promise.resolve({ action, targetId: id }),
      })['POST /v1/people/actions/confirm']!.run({
        body: {},
        now: new Date(),
        token: '',
        origin: ORIGIN,
        decision: {
          ok: true,
          capabilities: ['people.act'],
          operator: { id: 'op', userId: asker.userId, role: 'owner' },
          session: { id: asker.sessionId, userId: asker.userId, passkeyAt: new Date() },
        },
        record: () => Promise.resolve(true),
      })

      return result.body
    }
    const now = new Date()

    await requests().insertOne({
      _id: id,
      email: email('ana'),
      requestedAt: now,
      dueAt: new Date(now.getTime() + 30 * 86_400_000),
      status: 'requested',
      updatedAt: now,
    })
    expect(await change('block')).toMatchObject({ done: 'block', removal: { byOperator: false } })
    expect(await change('unblock')).toMatchObject({ done: 'unblock' })
    await removeAccount(id, now, nothing, nothing)
    expect(await change('unblock')).toEqual({ error: { code: 'deletion_requested' } })
  })

  test('the owner of a team with other people is not deleted, and the team stays', async () => {
    await teams().insertOne({
      tag,
      name: 'shared',
      ownerID: ana,
      members: [{ userId: ana }, { userId: bruno }],
    })
    expect(await removeAccount(ana.toHexString(), new Date(), nothing)).toBe('owns_shared_team')
    expect(await removalState(ana.toHexString())).toBeNull()
    expect(await users().findOne({ _id: ana })).not.toHaveProperty('mexericaBlockedAt')
  })

  test("the erasure starts without 30 days; someone else's team only loses the member", async () => {
    await teams().insertOne({
      tag,
      name: 'theirs',
      ownerID: bruno,
      members: [{ userId: bruno }, { userId: ana }],
    })
    // A clock before every other test's: a pass takes up whatever is due in the shared database.
    const now = new Date('2000-01-01T00:00:00Z')

    await removeAccount(ana.toHexString(), now, nothing)
    await eraseOriginData(new Date(now.getTime() + 1000))
    const state = await removalState(ana.toHexString())

    expect(['running', 'waiting', 'erased']).toContain(state!.state)
    expect(await users().findOne({ _id: ana, deletedAt: { $exists: false } })).toBeNull()
    const team = await teams().findOne({ tag })

    expect(team).not.toHaveProperty('deletedAt')
    expect(JSON.stringify(team!.members)).toContain(bruno.toHexString())
    if (state!.state === 'erased')
      expect(JSON.stringify(team!.members)).not.toContain(ana.toHexString())
    else expect(state!.erasedAt).toBeNull()
  }, 90_000)
})
