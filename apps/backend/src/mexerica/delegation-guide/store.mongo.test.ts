import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'

import { DELEGATION_GUIDE_TEAM_DATA } from './data'
import { DELEGATION_GUIDES, readGuides, saveGuide } from './store'

const hasMongo = Boolean(
  process.env.TEST_MONGODB_URI && process.env.TEST_MONGODB_URI === config.mongoUri,
)
const ana = { teamId: 'team-a', userId: 'ana' }
const bia = { teamId: 'team-a', userId: 'bia' }
const other = { teamId: 'team-b', userId: 'ana' }

describe.skipIf(!hasMongo)('delegation guides in MongoDB', () => {
  const savedDb = config.mongoDb

  beforeAll(async () => {
    await closeDb()
    Object.assign(config, {
      mongoDb: `nuphos_test_delegation_guide_${new ObjectId().toHexString()}`,
    })
    await connectDb()
  })

  afterAll(async () => {
    await db().dropDatabase()
    await closeDb()
    Object.assign(config, { mongoDb: savedDb })
  })

  test('the team guide is shared, each person’s is their own, and null restores the default', async () => {
    await saveGuide(ana, 'team', 'Reviews use the strongest model.')
    await saveGuide(ana, 'personal', 'Research stays cheap.')

    expect(await readGuides(bia)).toMatchObject({
      team: { text: 'Reviews use the strongest model.' },
      personal: null,
    })
    expect(await readGuides(ana)).toMatchObject({ personal: { text: 'Research stays cheap.' } })
    expect(await readGuides(other)).toEqual({ team: null, personal: null })
    await saveGuide(ana, 'personal', 'Second thoughts.')
    expect((await readGuides(ana)).personal?.text).toBe('Second thoughts.')
    expect(await db().collection(DELEGATION_GUIDES).countDocuments({})).toBe(2)
    await saveGuide(ana, 'personal', null)
    expect((await readGuides(ana)).personal).toBeNull()
  })

  test('erasing an account takes only that person’s guides; erasing a team takes the rest', async () => {
    const [entry] = DELEGATION_GUIDE_TEAM_DATA

    await saveGuide(ana, 'team', 'Team guide')
    await saveGuide(ana, 'personal', 'Ana A')
    await saveGuide(other, 'personal', 'Ana B')
    await saveGuide(bia, 'personal', 'Bia A')
    await entry!.eraseAccount!('ana')
    expect((await readGuides(ana)).personal).toBeNull()
    expect((await readGuides(other)).personal).toBeNull()
    expect(await readGuides(bia)).toMatchObject({
      team: { text: 'Team guide' },
      personal: { text: 'Bia A' },
    })
    await entry!.eraseTeam!('team-a')
    expect(await db().collection(DELEGATION_GUIDES).countDocuments({})).toBe(0)
  })
})
