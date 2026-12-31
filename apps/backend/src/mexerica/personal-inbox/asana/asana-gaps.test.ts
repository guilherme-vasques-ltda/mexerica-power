import { describe, expect, test } from 'bun:test'

import { comment, fakeTask } from './fake-asana.fixture'
import { access, asana, deps, later, list, pass, titles, useFakeAsana } from './harness.fixture'
import { asanaProvider } from './provider'
import { MAX_STORY_READS } from './round'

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
    expect(asana.storyReads()).toBe(MAX_STORY_READS + 5)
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

describe('aceite: perda de acesso', () => {
  for (const status of [403, 404]) {
    test(`a task that answers ${status} leaves on its own`, async () => {
      asana.tasks.set('1', [fakeTask('11'), fakeTask('12')])
      await list()
      asana.tasks.set('1', [
        fakeTask('11'),
        fakeTask('12', { modified_at: '2026-12-05T10:00:00.000Z' }),
      ])
      asana.failures.set('/tasks/12/stories', { status })
      const listing = await later()

      expect(titles(listing.items)).toEqual(['Tarefa 11'])
      expect(listing.coverage).toBe('complete')
      await expect(asanaProvider.context(access(), '1:12', deps)).rejects.toMatchObject({
        kind: 'access',
      })
    })
  }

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

  test('with nothing read yet the source is unavailable', async () => {
    asana.failures.set('/workspaces', { status: 429 })

    expect(await list()).toMatchObject({ coverage: 'unavailable', reason: 'rate_limited' })
  })
})
