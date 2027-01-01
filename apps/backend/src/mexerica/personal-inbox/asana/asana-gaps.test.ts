import { describe, expect, test } from 'bun:test'

import { assigned, comment, fakeTask, OTHER } from './fake-asana.fixture'
import { access, asana, deps, later, list, pass, titles, useFakeAsana } from './harness.fixture'
import { asanaProvider } from './provider'
import { MAX_REREADS, MAX_STORY_READS } from './round'

useFakeAsana()

describe('aceite: paginação incompleta', () => {
  const many = (count: number) => Array.from({ length: count }, (_, at) => fakeTask(`${100 + at}`))

  test('every page is followed up to the ceiling', async () => {
    asana.pageSize = 2
    asana.tasks.set('1', many(5))
    const { items, coverage } = await list()

    expect(items).toHaveLength(5)
    expect(coverage).toBe('complete')
  })

  test('tasks left beyond the ceiling make the answer partial', async () => {
    asana.pageSize = 2
    asana.tasks.set('1', many(7))
    const listing = await list()

    expect(listing.items).toHaveLength(6)
    expect(listing).toMatchObject({ coverage: 'partial', reason: 'limit' })
  })

  test('a round reads so many tasks’ stories and the next one the rest', async () => {
    asana.tasks.set('1', many(MAX_STORY_READS + 5))
    const first = await list()

    expect(first).toMatchObject({ coverage: 'partial', reason: 'limit' })
    expect(first.items).toHaveLength(MAX_STORY_READS)
    const second = await later()

    expect(second.coverage).toBe('complete')
    expect(second.items).toHaveLength(MAX_STORY_READS + 5)
    expect(asana.storyReads()).toBe(MAX_STORY_READS + 5 + MAX_REREADS)
  })

  test('older comments than one page make the conversation partial', async () => {
    asana.pageSize = 1
    asana.stories.set('11', [
      comment('1001', '2026-12-02T10:00:00.000Z'),
      comment('1002', '2026-12-03T10:00:00.000Z'),
    ])
    const context = await asanaProvider.context(access(), '1:11', deps)

    expect(context.partial).toBe(true)
    expect(context.entries.map(({ id }) => id)).toEqual(['1002'])
  })

  test('a row that is not understood is not reported as whole', async () => {
    asana.tasks.set('1', [fakeTask('11'), { gid: 'x' } as never])
    const listing = await list()

    expect(listing.items).toHaveLength(1)
    expect(listing.coverage).toBe('partial')
  })
})

describe('stories beyond one page', () => {
  const moved = (count: number) =>
    Array.from({ length: count }, (_, at) => ({
      gid: String(5000 + at),
      created_at: new Date(Date.UTC(2026, 11, 4) + at * 1000).toISOString(),
      resource_subtype: 'due_date_changed',
      created_by: OTHER,
    }))
  const talked = () => [
    assigned('1', '2026-12-02T10:00:00.000Z'),
    comment('2', '2026-12-03T10:00:00.000Z'),
  ]

  test('a comment behind a page of other stories is still read', async () => {
    asana.stories.set('11', [...talked(), ...moved(100)])
    const listing = await list()

    expect(listing.coverage).toBe('complete')
    expect(listing.items[0]?.reasons).toContain('comment')
  })

  test('a task read in half is partial and read again until whole', async () => {
    asana.stories.set('11', [...talked(), ...moved(300)])
    expect(await list()).toMatchObject({ coverage: 'partial', reason: 'limit' })
    const reads = asana.storyReads()

    asana.stories.set('11', talked())
    const listing = await later()

    expect(asana.storyReads()).toBeGreaterThan(reads)
    expect(listing.coverage).toBe('complete')
    expect(listing.items[0]?.reasons).toContain('comment')
  })

  test('a story that is not understood is not reported as whole', async () => {
    asana.stories.set('11', [...talked(), { gid: 'x' } as never])

    expect(await list()).toMatchObject({ coverage: 'partial', reason: 'limit' })
  })
})

describe('aceite: perda de acesso', () => {
  for (const status of [403, 404]) {
    test(`a listed task whose stories answer ${status} stays as assigned, and partial`, async () => {
      asana.tasks.set('1', [fakeTask('11'), fakeTask('12')])
      await list()
      asana.tasks.set('1', [
        fakeTask('11'),
        fakeTask('12', { modified_at: '2026-12-05T10:00:00.000Z' }),
      ])
      asana.failures.set('/tasks/12/stories', { status })
      const listing = await later()

      expect(titles(listing.items)).toEqual(['Tarefa 11', 'Tarefa 12'])
      expect(listing.items.find(({ ref }) => ref === '1:12')?.reasons).toEqual(['assigned'])
      expect(listing).toMatchObject({ coverage: 'partial', reason: 'access' })
      await expect(asanaProvider.context(access(), '1:12', deps)).rejects.toMatchObject({
        kind: 'access',
      })
    })
  }

  test('a task no longer listed leaves on its own', async () => {
    asana.tasks.set('1', [fakeTask('11'), fakeTask('12')])
    await list()
    asana.tasks.set('1', [fakeTask('11')])
    const listing = await later()

    expect(titles(listing.items)).toEqual(['Tarefa 11'])
    expect(listing.coverage).toBe('complete')
  })

  test('stories refused to every task listed are not reported as whole', async () => {
    asana.tasks.set('1', [fakeTask('11'), fakeTask('12')])
    asana.failures.set('/stories', { status: 403 })
    const listing = await list()

    expect(listing.items).toHaveLength(2)
    expect(listing).toMatchObject({ coverage: 'partial', reason: 'access' })
  })

  test('a workspace that refuses takes only its own rows', async () => {
    asana.workspaces.push({ gid: '2', name: 'Estúdio Exemplo' })
    asana.tasks.set('2', [fakeTask('21')])
    expect((await list()).items).toHaveLength(2)
    asana.failures.set('workspace=2', { status: 403 })
    const listing = await later()

    expect(titles(listing.items)).toEqual(['Tarefa 11'])
    expect(listing).toMatchObject({ coverage: 'partial', reason: 'access' })
  })

  test('a workspace that does not answer keeps what was known of it', async () => {
    asana.workspaces.push({ gid: '2', name: 'Estúdio Exemplo' })
    asana.tasks.set('2', [fakeTask('21')])
    await list()
    asana.failures.set('workspace=2', { status: 500 })
    const listing = await later()

    expect(listing.items).toHaveLength(2)
    expect(listing).toMatchObject({ coverage: 'partial', reason: 'unreachable' })
  })

  test('a workspace the person left takes its rows', async () => {
    asana.workspaces.push({ gid: '2', name: 'Estúdio Exemplo' })
    asana.tasks.set('2', [fakeTask('21')])
    await list()
    asana.workspaces.pop()

    expect(titles((await later()).items)).toEqual(['Tarefa 11'])
  })

  test('a token no longer taken is auth, wherever it happens', async () => {
    for (const [at, piece] of ['/workspaces', '/tasks?', '/stories'].entries()) {
      asana.failures.clear()
      asana.failures.set(piece, { status: 401 })
      const account = access({ accountId: `revogada-${at}` })

      await expect(asanaProvider.list(account, deps)).rejects.toMatchObject({ kind: 'auth' })
    }
    await expect(asanaProvider.context(access(), '1:11', deps)).rejects.toMatchObject({
      kind: 'auth',
    })
  })
})

describe('429', () => {
  test('nothing is asked until the time Asana gave, and what was read is kept', async () => {
    await list()
    asana.failures.set('/workspaces', { status: 429, retryAfter: 300 })
    const refused = await later()
    const retryAt = new Date(deps.now!() + 300_000).toISOString()

    expect(refused).toMatchObject({ coverage: 'partial', reason: 'rate_limited', retryAt })
    expect(refused.items).toHaveLength(1)
    const asked = asana.calls.length

    asana.failures.clear()
    expect(await later()).toMatchObject({ reason: 'rate_limited', retryAt })
    await expect(asanaProvider.context(access(), '1:11', deps)).rejects.toMatchObject({
      kind: 'rate_limited',
    })
    expect(asana.calls).toHaveLength(asked)
    pass(300_000)
    expect((await list()).coverage).toBe('complete')
  })

  test('on a task’s stories it stops the round and keeps the rest', async () => {
    asana.tasks.set('1', [fakeTask('11'), fakeTask('12')])
    await list()
    asana.tasks.set('1', [
      fakeTask('11'),
      fakeTask('12', { modified_at: '2026-12-05T10:00:00.000Z' }),
    ])
    asana.failures.set('/tasks/12/stories', { status: 429, retryAfter: 120 })
    const listing = await later()

    expect(listing).toMatchObject({ coverage: 'partial', reason: 'rate_limited' })
    expect(listing.items).toHaveLength(2)
  })

  test('a wait longer than an hour is cut to an hour', async () => {
    asana.failures.set('/workspaces', { status: 429, retryAfter: 86_400 })

    expect(await list()).toMatchObject({
      reason: 'rate_limited',
      retryAt: new Date(deps.now!() + 3_600_000).toISOString(),
    })
  })

  test('with nothing read yet the source is unavailable', async () => {
    asana.failures.set('/workspaces', { status: 429 })

    expect(await list()).toMatchObject({ coverage: 'unavailable', reason: 'rate_limited' })
  })
})
