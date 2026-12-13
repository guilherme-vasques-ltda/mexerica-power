import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db'
import { closeDb, connectDb, db } from '@/lib/db'
import { userSessions } from '@/lib/identity/sessions'

import { decodeCursor, findGestaoAccount, listGestaoAccounts } from './accounts'
import { gestaoOverview } from './overview'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const tag = randomBytes(5).toString('hex')
const leak = `hash_${randomBytes(6).toString('hex')}`
const NOW = new Date('2099-03-20T12:00:00Z')
const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000)
const mail = (name: string) => `${name}.${tag}@example.test`
const people = Array.from({ length: 7 }, () => new ObjectId())
const gone = new ObjectId()
const sameTime = ago(3)
const users = () => db().collection<Record<string, unknown>>('users')
const teamsCol = () => db().collection<Record<string, unknown>>('teams')
const deletions = () =>
  db().collection<{ _id: string } & Record<string, unknown>>('account_deletion_requests')
const base = { avatarURL: '', username: '', language: 'pt-BR', updatedAt: NOW }
// Only the accounts this test made; the database may hold others.
const mine = { createdFrom: ago(400), createdTo: ago(-1) }
const teamA = new ObjectId()
const teamB = new ObjectId()

describe.skipIf(!mongoEnabled)('management area accounts and totals', () => {
  beforeAll(async () => {
    await connectDb()
    await users().deleteMany({ createdAt: { $gte: mine.createdFrom } })
    await teamsCol().deleteMany({ createdAt: { $gte: mine.createdFrom } })
    await users().insertMany([
      {
        ...base,
        _id: people[0],
        email: mail('ana'),
        name: `Ana Souza ${tag}`,
        createdAt: ago(0.5),
        googleID: 'g',
        passwordHash: leak,
      },
      {
        ...base,
        _id: people[1],
        email: mail('bruno'),
        name: 'Bruno',
        createdAt: ago(5),
        appleID: 'a',
      },
      { ...base, _id: people[2], email: mail('carla'), name: 'Carla', createdAt: sameTime },
      { ...base, _id: people[3], email: mail('davi'), name: 'Davi', createdAt: sameTime },
      { ...base, _id: people[4], email: mail('eva'), name: 'Eva', createdAt: sameTime },
      { ...base, _id: people[5], email: mail('fabio'), name: 'Fabio', createdAt: ago(20) },
      { ...base, _id: people[6], email: mail('gil'), name: 'Gil', createdAt: ago(200) },
      {
        ...base,
        _id: gone,
        email: mail('gone'),
        name: 'Gone',
        createdAt: ago(2),
        deletedAt: ago(1),
      },
    ])
    const member = (id: ObjectId) => ({ userId: id, role: 'member', joinedAt: NOW })

    await teamsCol().insertMany([
      {
        _id: teamA,
        name: `A ${tag}`,
        createdAt: ago(10),
        members: [member(people[0]!), member(people[1]!)],
      },
      {
        _id: teamB,
        name: `B ${tag}`,
        createdAt: ago(40),
        members: [member(people[0]!), { ...member(people[2]!), deletedAt: ago(1) }],
      },
      {
        _id: new ObjectId(),
        name: `C ${tag}`,
        createdAt: ago(5),
        deletedAt: ago(1),
        members: [member(people[1]!)],
      },
    ])
    await agentConversations().insertOne({
      _id: `conv-${tag}`,
      userId: people[1]!.toHexString(),
      lastActiveAt: ago(2),
    } as never)
    await userSessions().insertOne({
      _id: new ObjectId(),
      userId: people[1]!.toHexString(),
      lastUsedAt: ago(1),
      expiresAt: ago(-5),
    } as never)
    await deletions().insertMany([
      { _id: people[5]!.toHexString(), status: 'requested', requestedAt: ago(25), dueAt: ago(-5) },
      {
        _id: people[6]!.toHexString(),
        status: 'in_progress',
        requestedAt: ago(40),
        dueAt: ago(10),
      },
    ])
  })

  afterAll(async () => {
    await users().deleteMany({ _id: { $in: [...people, gone] } })
    await teamsCol().deleteMany({ name: new RegExp(tag) })
    await agentConversations().deleteMany({ _id: `conv-${tag}` } as never)
    await userSessions().deleteMany({ userId: people[1]!.toHexString() } as never)
    await deletions().deleteMany({ _id: { $in: people.map((id) => id.toHexString()) } } as never)
    await closeDb()
  })

  test('rows are masked on the server: no full address, name or secret leaves', async () => {
    const page = await listGestaoAccounts({ filter: mine }, NOW)
    const text = JSON.stringify(page)

    expect(page.accounts[0]).toMatchObject({
      id: people[0]!.toHexString(),
      email: 'a•••@e•••.test',
      name: 'A. T.'.replace('T', tag[0]!.toUpperCase()),
      signInMethods: ['email', 'google'],
      teamCount: 2,
      lastUseAt: null,
      deletion: null,
    })
    for (const name of ['ana', 'bruno', 'carla']) expect(text).not.toContain(mail(name))
    expect(text).not.toContain('Souza')
    expect(text).not.toContain(leak)
  })

  test('last use, teams and deletion state come from their own records', async () => {
    const page = await listGestaoAccounts({ filter: mine }, NOW)
    const byId = new Map(page.accounts.map((row) => [row.id, row]))

    expect(byId.get(people[1]!.toHexString())).toMatchObject({
      teamCount: 1,
      lastUseAt: ago(1).toISOString(),
    })
    expect(byId.get(people[2]!.toHexString())?.teamCount).toBe(0)
    expect(byId.get(people[5]!.toHexString())?.deletion).toBe('requested')
    expect(byId.get(people[6]!.toHexString())?.deletion).toBe('in_progress')
    expect(byId.has(gone.toHexString())).toBe(false)
  })

  test('pages keep their place, even across accounts made at the same instant', async () => {
    const seen: string[] = []
    let cursor: string | undefined
    let total: number | undefined

    do {
      const page = await listGestaoAccounts({ filter: mine, limit: 2, cursor }, NOW)

      total = page.total
      seen.push(...page.accounts.map((row) => row.id))
      cursor = page.nextCursor ?? undefined
    } while (cursor)
    expect(total).toBe(7)
    expect(seen).toHaveLength(7)
    expect(new Set(seen).size).toBe(7)
    expect(seen[0]).toBe(people[0]!.toHexString())
    expect(seen.at(-1)).toBe(people[6]!.toHexString())
  })

  test('a filter narrows both the page and the total', async () => {
    const page = await listGestaoAccounts(
      { filter: { createdFrom: ago(4), createdTo: ago(-1) } },
      NOW,
    )

    expect(page.total).toBe(4)
    expect(page.accounts.map((row) => row.id)).toContain(people[3]!.toHexString())
  })

  test('a broken cursor is refused, never read as the first page', async () => {
    for (const cursor of [
      'x',
      Buffer.from('[1]').toString('base64url'),
      Buffer.from('["a","b"]').toString('base64url'),
    ]) {
      expect(() => decodeCursor(cursor)).toThrow(RangeError)
    }
    expect(decodeCursor(undefined)).toBeNull()
  })

  test('only the exact address or id finds an account; fragments and deleted accounts do not', async () => {
    expect((await findGestaoAccount({ email: mail('bruno').toUpperCase() }, NOW))?.id).toBe(
      people[1]!.toHexString(),
    )
    expect((await findGestaoAccount({ id: people[2]!.toHexString() }, NOW))?.email).toBe(
      'c•••@e•••.test',
    )
    for (const by of [
      { email: 'bruno' },
      { email: `.${tag}@example.test` },
      { email: '' },
      { email: mail('gone') },
      { id: gone.toHexString() },
      { id: 'not-an-id' },
      { id: '123456789012' },
    ]) {
      expect(await findGestaoAccount(by, NOW)).toBeNull()
    }
  })

  test('totals say their window and do not count deleted accounts or teams', async () => {
    const overview = await gestaoOverview(NOW)

    expect(overview.generatedAt).toBe(NOW.toISOString())
    expect(overview.timezone).toBe('UTC')
    expect(overview.accounts).toMatchObject({ new1d: 1, new7d: 5, new30d: 6 })
    expect(overview.accounts.total).toBeGreaterThanOrEqual(7)
    expect(overview.teams.new30d).toBe(1)
    expect(overview.active.counts).toBe('turns')
    expect(overview.deletions.dueIn7d).toBeGreaterThanOrEqual(1)
    expect(overview.deletions.overdue).toBeGreaterThanOrEqual(1)
  })
})
