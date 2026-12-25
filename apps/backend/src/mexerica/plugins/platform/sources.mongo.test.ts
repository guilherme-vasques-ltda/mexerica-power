// The catalog over what is really connected. Needs TEST_MONGODB_URI.
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { personalCredentials } from '@/models'

import { MAIL_ID } from '../../mail/manifest'
import { activateMail, deactivateMail } from '../../mail/plugin'

import { projectPlugins } from './projection'
import { GMAIL_ID, officialRegistry } from './registry'
import { currentSources } from './sources'

const [teamId, userId] = [new ObjectId().toHexString(), new ObjectId().toHexString()]
const list = (scope = { teamId, userId }) =>
  projectPlugins(officialRegistry(), scope, currentSources)
const gmail = async (scope?: { teamId: string; userId: string }) =>
  (await list(scope)).find(({ id }) => id === GMAIL_ID)?.state

beforeAll(async () => {
  if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
    throw new Error('Use an isolated test database')
  await connectDb()
})
afterEach(async () => {
  await personalCredentials().deleteMany({ userId })
})
afterAll(closeDb)

describe('currentSources', () => {
  test('projects the live configuration without throwing or writing', async () => {
    expect(await list()).toHaveLength(9)
    expect((await list()).some((item) => item.state === 'error')).toBe(false)
  })

  test('E-mail follows whether this person turned it on in this team', async () => {
    const mail = async (scope = { teamId, userId }) =>
      (await list(scope)).find(({ id }) => id === MAIL_ID)?.state

    expect(await mail()).toBe('unavailable')
    await activateMail({ teamId, userId })
    expect(await mail()).toBe('available')
    expect(await mail({ teamId, userId: new ObjectId().toHexString() })).toBe('unavailable')
    await deactivateMail({ teamId, userId })
    expect(await mail()).toBe('unavailable')
  })

  test("Gmail follows the person's own account in the team, not a server setting", async () => {
    expect(await gmail()).toBe('unavailable')
    await personalCredentials().insertOne({
      _id: new ObjectId(),
      provider: 'gmail',
      login: 'ana@example.com',
      teamId,
      userId,
    } as never)
    expect(await gmail()).toBe('available')
    expect(await gmail({ teamId, userId: new ObjectId().toHexString() })).toBe('unavailable')
    expect(await gmail({ teamId: new ObjectId().toHexString(), userId })).toBe('unavailable')
  })
})
