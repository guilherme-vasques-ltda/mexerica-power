import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import { buildAtlasError } from '../atlas/error.ts'

let answer: () => Promise<unknown>

mock.module('../atlas/client.ts', { namedExports: { call: () => answer() } })
const { skillsDiscoverChannels } = await import('./skills-discover.ts')
const { readSkillPackCapabilities } = await import('./skill-packs.ts')
const discover = () => skillsDiscoverChannels['mexerica:skillsDiscoverCapabilities'](null, 't')

test('an old server offers no skill catalogs', async () => {
  answer = () =>
    Promise.reject(buildAtlasError('Route GET /teams/t/x not found', 'route_not_found'))
  assert.equal(await discover(), null)
  assert.equal(await readSkillPackCapabilities('t'), false)
})

test('a lost connection stays an error, so the page can offer to try again', async () => {
  answer = () => Promise.reject(new Error('offline'))
  await assert.rejects(discover())
  await assert.rejects(readSkillPackCapabilities('t'))
})
