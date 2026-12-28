import { afterEach, beforeEach, expect, setSystemTime, spyOn, test } from 'bun:test'

import * as outbound from '@/lib/net/safe-outbound'

import { discoverSkills } from './catalog'
import { skillDescription } from './client'

const SKILL = '---\nname: pdf\ndescription: Does PDFs\n---\n'
const hit = (skillId: string) => ({
  id: `acme/skills/${skillId}`,
  source: 'acme/skills',
  skillId,
  name: skillId,
  installs: 1,
})
const start = new Date('2026-12-25T12:00:00Z').getTime()
const minutes = (count: number) => setSystemTime(new Date(start + count * 60_000))
let asked: string[] = []
let answer: (url: string) => Response | Promise<Response>
let spy: ReturnType<typeof spyOn>

beforeEach(() => {
  asked = []
  setSystemTime(new Date(start))
  spy = spyOn(outbound, 'pinnedFetch').mockImplementation(async (url: string) => {
    asked.push(url)

    return await answer(url)
  })
})
afterEach(() => {
  spy.mockRestore()
  setSystemTime()
})

const status = (code: number) => new Response(null, { status: code })

test('a skill whose folders GitHub says are missing is not asked again for a day', async () => {
  answer = () => status(404)
  expect(await skillDescription(hit('none'))).toBeNull()
  expect(asked).toHaveLength(3)
  answer = () => new Response(SKILL)
  minutes(61)
  expect(await skillDescription(hit('none'))).toBeNull()
  minutes(24 * 60 + 1)
  expect(await skillDescription(hit('none'))).toBe('Does PDFs')
})

for (const [name, fail, requests] of [
  ['limited', () => status(429), 1],
  ['down', () => status(503), 3],
  ['silent', () => Promise.reject(new Error('timed out')), 1],
  // A missing folder and a failed one: the skill may be in the one that failed.
  ['mixed', (url: string) => status(url.includes('.claude') ? 503 : 404), 3],
] as const)
  test(`a description GitHub failed to give (${name}) is asked again after an hour`, async () => {
    answer = fail
    expect(await skillDescription(hit(name))).toBeNull()
    expect(asked).toHaveLength(requests)
    answer = () => new Response(SKILL)
    minutes(59)
    expect(await skillDescription(hit(name))).toBeNull()
    minutes(61)
    expect(await skillDescription(hit(name))).toBe('Does PDFs')
  })

for (const [name, body] of [
  ['empty', ''],
  ['huge', 'x'.repeat(64 * 1024 + 1)],
] as const)
  test(`a file GitHub did send but that is ${name} is not asked again for a day`, async () => {
    answer = () => new Response(body)
    expect(await skillDescription(hit(name))).toBeNull()
    expect(asked).toHaveLength(3)
    minutes(61)
    expect(await skillDescription(hit(name))).toBeNull()
    expect(asked).toHaveLength(3)
  })

test('a description found after another folder failed is asked again after an hour', async () => {
  answer = (url) => (url.includes('HEAD/skills/') ? status(503) : new Response(SKILL))
  expect(await skillDescription(hit('second'))).toBe('Does PDFs')
  answer = () => new Response(SKILL.replace('Does PDFs', 'The right one'))
  minutes(59)
  expect(await skillDescription(hit('second'))).toBe('Does PDFs')
  minutes(61)
  expect(await skillDescription(hit('second'))).toBe('The right one')
})

test('an answer cut off midway costs one description, not the whole list', async () => {
  answer = () =>
    new Response(
      new ReadableStream({
        start: (controller) => controller.error(new Error('timed out')),
      }),
    )
  expect(await skillDescription(hit('cut'))).toBeNull()
})

test('stars are asked for while the descriptions still come, each within its own limit', async () => {
  const busy = { describe: 0, stars: 0 }
  const most = { describe: 0, stars: 0, both: 0 }
  const work = async (kind: 'describe' | 'stars') => {
    busy[kind]++
    most[kind] = Math.max(most[kind], busy[kind])
    most.both = Math.max(most.both, busy.describe + busy.stars)
    await new Promise((done) => setTimeout(done, 5))
    busy[kind]--

    return null
  }
  const hits = Array.from({ length: 24 }, (_, i) => ({
    ...hit(`s${String(i)}`),
    source: `acme/r${String(i)}`,
  }))

  await discoverSkills(
    { query: 'x', category: 'popular' },
    {
      search: () => Promise.resolve(hits),
      describe: () => work('describe'),
      stars: () => work('stars'),
    },
  )
  expect(most).toEqual({ describe: 8, stars: 4, both: 12 })
})
