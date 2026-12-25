import { randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'

import { freshPackage, packageContents } from './model'
import { botPackages, eraseBotPackages, mongoPackageStore as store } from './store'
import { packageArchive } from './test-support'

const NOW = new Date('2026-12-23T12:00:00Z')

describe.skipIf(!process.env.TEST_MONGODB_URI)('the real package store', () => {
  let owner = { botId: '', teamId: 'team-fake', ownerId: 'owner-fake' }
  const { manifest, files } = packageArchive()
  const installed = freshPackage(packageContents(manifest, files)!)

  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !config.mongoDb.includes('test'))
      throw new Error('Disposable Mongo required')
    await connectDb()
  })
  beforeEach(async () => {
    owner = { ...owner, botId: randomUUID() }
    await store.install(owner, installed, NOW)
  })
  afterEach(async () => {
    await botPackages().deleteMany({ teamId: owner.teamId })
  })
  afterAll(() => closeDb())

  test('installs once and reads only for its owner and team', async () => {
    await store.install(owner, { ...installed, version: '9.0.0' }, NOW)
    expect((await store.read(owner))?.version).toBe('1.0.0')
    expect(await store.read({ ...owner, ownerId: 'other' })).toBeNull()
    expect(await store.read({ ...owner, teamId: 'other' })).toBeNull()
    expect(await store.list(owner.teamId, owner.ownerId)).toEqual([
      { botId: owner.botId, packageId: 'shop-helper', version: '1.0.0' },
    ])
  })

  test('of two changes to one revision, one lands', async () => {
    const results = await Promise.all(
      ['1.1.0', '1.2.0'].map((version) =>
        store.replace(owner, { ...installed, version, revision: 2 }, NOW),
      ),
    )

    expect(results.filter(Boolean)).toHaveLength(1)
  })

  test('goes with the team', async () => {
    await eraseBotPackages({ teamId: owner.teamId })
    expect(await store.read(owner)).toBeNull()
  })
})
