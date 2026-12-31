// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same replica set.
import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { useInstaboxMachines } from '@/lib/test/doubles/instabox-machines'

import { ownerIsLeaving } from './account-teams'
import { DAY, NOW, ago, col, count, reset, seedTeam, seedUser } from './fixtures'
import { boxesDomain, runtimesDomain } from './machines'
import { ORIGIN_DOMAINS, eraseOriginData } from './run'

import type { ObjectId } from 'mongodb'

const asked: string[] = []

useInstaboxMachines({
  machineState: (_conn, sandboxId) => {
    asked.push(sandboxId)

    return Promise.resolve('suspended')
  },
})

const { requestAccountDeletion } = await import('@/lib/identity/account-deletion')
const { mapUser } = await import('@/lib/identity/shared')
const { pauseLeaverBoxes, pauseLeftBoxes } = await import('./leaving-boxes')

const killed: string[] = []
const domains = ORIGIN_DOMAINS.map((domain) =>
  domain.name === 'team-runtimes'
    ? runtimesDomain(async () => true)
    : domain.name === 'team-boxes'
      ? boxesDomain(
          async () => true,
          async () => true,
          async ({ box }) => {
            killed.push(box.sandboxId!)

            return true
          },
        )
      : domain,
)
const erase = (now: Date) => eraseOriginData(now, domains, () => [])
const later = (days: number) => new Date(NOW.getTime() + days * DAY)

/** The provider: which machines run, and which refuse to pause. */
const running = new Set<string>()
const refusing = new Set<string>()
const deps = {
  running: async ({ box }: { box: { sandboxId?: string } }) => running.has(box.sandboxId!),
  pause: async ({ box }: { box: { sandboxId?: string } }) => {
    if (refusing.has(box.sandboxId!)) throw new Error('the provider is down')
    running.delete(box.sandboxId!)
  },
}

async function seedBox(user: ObjectId, team: ObjectId, name: string) {
  const id = `${name}-${team.toHexString()}`

  await col('agent_devices').insertOne({
    userId: user.toHexString(),
    deviceId: id,
    box: { provider: 'instabox', teamId: team.toHexString(), sandboxId: id },
  })
  running.add(id)

  return id
}

const request = (user: ObjectId, requestedAt = NOW) =>
  col('account_deletion_requests').insertOne({
    _id: user.toHexString() as never,
    email: 'x',
    requestedAt,
    dueAt: new Date(requestedAt.getTime() + 30 * DAY),
    status: 'requested',
    updatedAt: requestedAt,
    boxesPending: true,
  })
const pending = async (user: ObjectId) =>
  (await col('account_deletion_requests').findOne({ _id: user.toHexString() as never }))
    ?.boxesPending
const person = () => seedUser(`${randomBytes(6).toString('hex')}@example.com`)

describe.skipIf(!process.env.TEST_MONGODB_URI)('the Boxes of an account being deleted', () => {
  const box = config.box

  beforeAll(async () => {
    config.box = { ...box, instabox: { apiKey: 'test-key' } }
    await connectDb()
  })
  beforeEach(async () => {
    await reset()
    await col('agent_devices').deleteMany({ 'box.provider': 'instabox' })
    running.clear()
    refusing.clear()
    killed.length = 0
  })
  afterAll(async () => {
    config.box = box
    await closeDb()
  })

  test('asking to delete the account reaches the Boxes of the person’s own teams at once', async () => {
    const user = await person()
    const id = await seedBox(user, await seedTeam(user), 'mine')
    const password = randomBytes(12).toString('base64url')

    await col('users').updateOne(
      { _id: user },
      { $set: { passwordHash: await Bun.password.hash(password) } },
    )
    const doc = await col('users').findOne({ _id: user })

    await requestAccountDeletion(mapUser(doc as never), { confirmation: 'DELETE', password })
    for (let i = 0; i < 50 && (await pending(user)); i++) await Bun.sleep(20)

    expect(asked).toEqual([id])
    expect(await pending(user)).toBeUndefined()
  })

  test('they pause with everything kept, and a team someone else owns keeps its own', async () => {
    const user = await person()
    const other = await person()
    const mine = await seedBox(user, await seedTeam(user), 'mine')
    const theirs = await seedBox(user, await seedTeam(other, undefined, [user]), 'theirs')

    await request(user)
    await pauseLeaverBoxes(user.toHexString(), deps)

    expect([...running]).toEqual([theirs])
    expect(await count('agent_devices', { deviceId: mine, 'box.sandboxId': mine })).toBe(1)
    expect(killed).toEqual([])
  })

  test('one the person starts again stays on, and only a pause that failed is tried again', async () => {
    const user = await person()
    const team = await seedTeam(user)
    const first = await seedBox(user, team, 'first')
    const second = await seedBox(user, team, 'second')

    refusing.add(second)
    await request(user)
    await pauseLeaverBoxes(user.toHexString(), deps)
    expect([...running]).toEqual([second])
    expect(await pending(user)).toEqual([second])

    running.add(first)
    refusing.clear()
    await pauseLeftBoxes(deps)
    expect([...running]).toEqual([first])
    expect(await pending(user)).toBeUndefined()

    await pauseLeftBoxes(deps)
    await erase(later(29))
    expect([...running]).toEqual([first])
    expect(await count('agent_devices', { deviceId: first })).toBe(1)
  })

  test('a team someone joined before a pause was tried again keeps its Boxes on', async () => {
    const user = await person()
    const mate = await person()
    const team = await seedTeam(user)
    const id = await seedBox(user, team, 'mine')

    refusing.add(id)
    await request(user)
    await pauseLeaverBoxes(user.toHexString(), deps)
    refusing.clear()
    const theirs = await seedBox(mate, team, 'mate')

    await col('teams').updateOne({ _id: team }, {
      $push: { members: { userId: mate, role: 'EDITOR', joinedAt: NOW } },
    } as never)
    await pauseLeftBoxes(deps)

    expect(running).toEqual(new Set([id, theirs]))
    expect(await pending(user)).toBeUndefined()
  })

  test('the free Box cleanup leaves their team alone until its own erasure', async () => {
    const user = await person()
    const other = await person()
    const team = (await seedTeam(user)).toHexString()
    const elsewhere = (await seedTeam(other, undefined, [user])).toHexString()

    expect(await ownerIsLeaving(team)).toBe(false)
    await request(user, ago(30))
    expect(await ownerIsLeaving(team)).toBe(true)
    expect(await ownerIsLeaving(elsewhere)).toBe(false)

    await erase(NOW)
    await erase(later(29))
    expect(await ownerIsLeaving(team)).toBe(true)
  }, 20_000)

  test('when the account is due they pause again, and go only with the team 30 days later', async () => {
    const user = await person()
    const team = await seedTeam(user)
    const id = await seedBox(user, team, 'mine')

    await request(user, ago(30))
    await pauseLeaverBoxes(user.toHexString(), deps)
    running.add(id)

    await erase(NOW)
    expect(await count('teams', { _id: team, deletedAt: NOW })).toBe(1)
    await pauseLeftBoxes(deps)
    expect([...running]).toEqual([])
    expect(killed).toEqual([])

    await erase(later(29))
    expect(killed).toEqual([])
    expect(await count('agent_devices', { deviceId: id })).toBe(1)

    await erase(later(31))
    expect(killed).toEqual([id])
    expect(await count('agent_devices', { deviceId: id })).toBe(0)
  }, 20_000)
})
