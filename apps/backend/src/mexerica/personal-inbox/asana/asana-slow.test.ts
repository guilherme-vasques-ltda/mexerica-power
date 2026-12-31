// A slow or half-answering Asana. The clock is moved by hand: each request takes its time at once.
import { afterEach, describe, expect, setSystemTime, test } from 'bun:test'

import { assigned, comment, fakeTask, OTHER } from './fake-asana.fixture'
import { access, asana, deps, later, list, pass, titles, useFakeAsana } from './harness.fixture'
import { asanaProvider } from './provider'

useFakeAsana()
afterEach(() => {
  setSystemTime()
})

/** The next minute's read with every request taking this long, and how long it took. */
async function slowly(ms: number) {
  pass(60_000)
  const start = Date.now()
  let now = start
  const fetch = (url: string, init: RequestInit) => {
    now += ms
    setSystemTime(new Date(now))

    return asana.fetch(url, init)
  }
  const listing = await asanaProvider.list(access(), { ...deps, fetch })
  const took = now - start

  return { listing, took }
}

const moved = (count: number) =>
  Array.from({ length: count }, (_, at) => ({
    gid: String(5000 + at),
    created_at: '2026-12-04T10:00:00.000Z',
    resource_subtype: 'due_date_changed',
    created_by: OTHER,
  }))

describe('a slow Asana', () => {
  test('a round with a three-page task ends before the server gives up', async () => {
    asana.stories.set('11', [assigned('1', '2026-12-02T10:00:00.000Z'), ...moved(300)])
    const { listing, took } = await slowly(4200)

    expect(took).toBeLessThan(20_000)
    expect(listing).toMatchObject({ coverage: 'partial', reason: 'limit' })
    expect(titles(listing.items)).toEqual(['Tarefa 11'])
  })

  test('what a whole read found stays when a later one is cut short', async () => {
    const talked = comment('2', '2026-12-05T10:00:00.000Z')

    asana.stories.set('11', [talked])
    await list()
    const later = moved(100).map((story) => ({ ...story, created_at: '2026-12-06T10:00:00.000Z' }))

    asana.stories.set('11', [talked, ...later])
    asana.tasks.set('1', [fakeTask('11', { modified_at: '2026-12-06T10:00:00.000Z' })])
    const { listing } = await slowly(4000)

    expect(listing.items[0]?.reasons).toContain('comment')
  })

  test('tasks and workspaces not reached keep what was known of them', async () => {
    asana.workspaces.push({ gid: '2', name: 'Estúdio Exemplo' })
    asana.tasks.set('2', [fakeTask('21')])
    await list()
    await later()
    const { listing } = await slowly(9500)

    expect(titles(listing.items)).toEqual(['Tarefa 11', 'Tarefa 21'])
    expect(listing.coverage).toBe('partial')
  })
})

describe('tasks that are never read whole', () => {
  const refused = Array.from({ length: 40 }, (_, at) =>
    fakeTask(String(200 + at), { modified_at: '2026-12-10T10:00:00.000Z' }),
  )

  for (const [name, changed] of [
    ['a changed task', '2026-12-05T10:00:00.000Z'],
    ['a new comment on an unchanged task', '2026-12-01T10:00:00.000Z'],
  ] as const) {
    test(`forty of them do not starve ${name}`, async () => {
      for (const task of refused) asana.failures.set(`/tasks/${task.gid}/`, { status: 403 })
      asana.tasks.set('1', [...refused, fakeTask('11')])
      await list()
      await later()
      asana.stories.set('11', [comment('9', '2026-12-05T10:00:00.000Z')])
      asana.tasks.set('1', [...refused, fakeTask('11', { modified_at: changed })])
      let reads = 0
      let found = false

      while (!found && reads < 5) {
        const { items } = await later()

        found = items.find(({ ref }) => ref === '1:11')?.reasons.includes('comment') === true
        reads++
      }
      expect(found).toBe(true)
    })
  }

  test('one that waits its turn is still not reported as whole', async () => {
    for (const task of refused) asana.failures.set(`/tasks/${task.gid}/`, { status: 403 })
    asana.tasks.set('1', refused)
    await list()

    expect(await later()).toMatchObject({ coverage: 'partial', reason: 'access' })
  })
})

describe('the worst of a slow or limited Asana', () => {
  test('after a wait cut to one hour the account is read whole again', async () => {
    asana.failures.set('/workspaces', { status: 429, retryAfter: 86_400 })
    const limited = await list()

    expect(Date.parse(limited.retryAt!) - deps.now!()).toBe(3_600_000)
    asana.failures.clear()
    pass(3_600_000)
    expect((await list()).coverage).toBe('complete')
  })

  test('every request taking 9.9 s in three workspaces still ends in time', async () => {
    for (const gid of ['2', '3']) {
      asana.workspaces.push({ gid, name: gid })
      asana.tasks.set(gid, [fakeTask(`${gid}1`)])
    }
    const { listing, took } = await slowly(9900)

    expect(took).toBeLessThan(20_000)
    expect(listing.coverage).not.toBe('complete')
  })

  test('with 45 of 100 tasks never whole, a new comment on any other still shows', async () => {
    const bad = Array.from({ length: 45 }, (_, at) =>
      fakeTask(String(200 + at), { modified_at: '2026-12-10T10:00:00.000Z' }),
    )
    const good = Array.from({ length: 55 }, (_, at) => fakeTask(String(400 + at)))

    for (const task of bad) asana.failures.set(`/tasks/${task.gid}/`, { status: 403 })
    asana.tasks.set('1', [...bad, ...good])
    for (let round = 0; round < 5; round++) await later()
    let worst = 0

    for (const { gid } of good) {
      asana.stories.set(gid, [comment(`9${gid}`, '2026-12-15T10:00:00.000Z')])
      let found = false
      let reads = 0

      while (!found && reads <= 40) {
        const { items } = await later()

        found = items.find(({ ref }) => ref === `1:${gid}`)?.reasons.includes('comment') === true
        reads++
      }
      worst = Math.max(worst, reads)
    }

    expect(worst).toBeLessThanOrEqual(12)
  })
})
