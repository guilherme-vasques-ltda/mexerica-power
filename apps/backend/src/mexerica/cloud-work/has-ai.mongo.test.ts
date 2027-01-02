import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { users } from '@/lib/identity/shared'

import { cloudBench, LIMITS } from './bench.fixture'
import { cloudAvailability } from './availability'
import { cloudWorkDeps } from './deps'

const person = new ObjectId()
const userId = person.toHexString()
const before = {
  mexericaPi: config.mexericaPi,
  mexericaPiTeams: config.mexericaPiTeams,
  mexericaAiGateway: config.mexericaAiGateway,
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('the AI a cloud computer answers with', () => {
  beforeAll(async () => {
    await connectDb()
    await users().insertOne({ _id: person, signupSource: 'google' } as never)
    config.mexericaAiGateway = {
      ...before.mexericaAiGateway,
      enabled: true,
      routes: [{ id: 'mexerica', route: 'dynamic/mexerica' }],
      allowedUsers: [userId],
    }
  })
  afterAll(async () => {
    Object.assign(config, before)
    await users().deleteOne({ _id: person })
    await closeDb()
  })

  test('a team without Pi is offered no cloud computer, which could not answer there', async () => {
    const bench = cloudBench()
    const deps = { ...bench.deps, hasAi: cloudWorkDeps().hasAi }
    const ask = async (teamId: string) => (await cloudAvailability({ teamId, userId }, deps)).reason

    bench.limits.set('with-pi', LIMITS)
    bench.limits.set('without', LIMITS)
    config.mexericaPi = 'teams'
    config.mexericaPiTeams = ['with-pi']

    expect(await ask('with-pi')).toBeUndefined()
    expect(await ask('without')).toBe('off')
    config.mexericaPi = 'off'
    expect(await ask('with-pi')).toBe('off')
  })
})
