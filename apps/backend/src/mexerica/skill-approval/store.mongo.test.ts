import { randomUUID } from 'node:crypto'

import { afterAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb, db } from '@/lib/db'

import { HELD_COLLECTION, mongoSkillApprovalStore as store } from './store'

describe.skipIf(!process.env.TEST_MONGODB_URI)('skill approval store on Mongo', () => {
  const teamId = randomUUID().replaceAll('-', '').slice(0, 24)
  const scope = `teams/${teamId}`

  afterAll(async () => {
    await db().collection(HELD_COLLECTION).deleteMany({ teamId })
    await closeDb()
  })

  test('what is held is read without the queue page: 201 new skills and a waiting change', async () => {
    await connectDb()
    for (let i = 0; i <= 200; i++)
      await store.hold({
        scope,
        teamId,
        name: `s${i}`,
        requestedBy: 'u1',
        source: 'desktop',
        requestedAt: new Date(i),
      })
    await store.hold({
      scope,
      teamId,
      name: 'changed',
      requestedBy: 'u2',
      source: 'desktop',
      requestedAt: new Date(500),
      edit: { base: [], changed: [], removed: [] },
    })

    expect(await store.held(scope)).toHaveLength(200)
    const names = await store.newNames(scope)

    expect(names).toHaveLength(201)
    expect(names).toContain('s200')
    expect(names).not.toContain('changed')
    expect(await store.waiting(scope, 's200')).toMatchObject({ name: 's200', requestedBy: 'u1' })
    expect(await store.waiting(scope, 'missing')).toBeNull()
    expect((await store.heldBy({ requestedBy: 'u2' })).map((skill) => skill.name)).toEqual([
      'changed',
    ])
    expect(await store.heldBy({ teamId })).toHaveLength(202)
  })
})
