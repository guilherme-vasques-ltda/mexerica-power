import { describe, expect, test } from 'bun:test'

import { assigned, comment, fakeTask, ME, OTHER } from './fake-asana.fixture'
import { access, asana, deps, later, list, titles, useFakeAsana } from './harness.fixture'
import { asanaProvider } from './provider'
import { MAX_REREADS } from './round'

useFakeAsana()

describe('aceite: dois projetos de mesmo nome', () => {
  test('the tasks stay two rows, each with its own ref and link', async () => {
    asana.tasks.set('1', [
      fakeTask('11', { name: 'Revisar texto', projects: [{ name: 'Lançamento' }] }),
      fakeTask('12', { name: 'Revisar texto', projects: [{ name: 'Lançamento' }] }),
    ])
    const { items, coverage } = await list()

    expect(coverage).toBe('complete')
    expect(items.map(({ ref }) => ref).toSorted((a, b) => a.localeCompare(b))).toEqual([
      '1:11',
      '1:12',
    ])
    expect(items.map(({ place }) => place)).toEqual(['Lançamento', 'Lançamento'])
    expect(new Set(items.map(({ url }) => url)).size).toBe(2)
  })

  test('two workspaces of the same name do not merge either', async () => {
    asana.workspaces.push({ gid: '2', name: asana.workspaces[0]!.name })
    asana.tasks.set('2', [fakeTask('21')])
    const { items } = await list()

    expect(items.map(({ ref }) => ref).toSorted((a, b) => a.localeCompare(b))).toEqual([
      '1:11',
      '2:21',
    ])
  })
})

describe('aceite: prazo só de data', () => {
  test('a date stays a date in any time zone, and a time stays a time', async () => {
    const zone = process.env.TZ

    for (const [at, each] of [
      'Pacific/Kiritimati',
      'America/Sao_Paulo',
      'Pacific/Niue',
    ].entries()) {
      process.env.TZ = each
      asana.tasks.set('1', [
        fakeTask('11', { due_on: '2027-01-05' }),
        fakeTask('12', { due_on: '2027-01-05', due_at: '2027-01-05T02:00:00.000Z' }),
        fakeTask('13', { due_on: null }),
      ])
      const { items } = await asanaProvider.list(access({ accountId: `zona-${at}` }), deps)
      const due = Object.fromEntries(items.map((item) => [item.ref, item.due]))

      expect(due['1:11']).toEqual({ date: '2027-01-05' })
      expect(due['1:12']).toEqual({ at: '2027-01-05T02:00:00.000Z' })
      expect(due['1:13']).toBeUndefined()
    }
    if (zone === undefined) delete process.env.TZ
    else process.env.TZ = zone
  })

  test('a date that changes while nothing else does is shown as it is now', async () => {
    asana.tasks.set('1', [fakeTask('11', { due_on: '2027-01-05' })])
    await list()
    asana.tasks.set('1', [
      fakeTask('11', { due_on: '2027-01-09', modified_at: '2026-12-21T10:00:00.000Z' }),
    ])

    expect((await later()).items[0]?.due).toEqual({ date: '2027-01-09' })
  })
})

describe('what counts as activity', () => {
  const at = (day: string) => `2026-12-${day}T10:00:00.000Z`

  test('being assigned and other people’s comments move the version', async () => {
    asana.stories.set('11', [assigned('1001', at('02'))])
    const first = (await list()).items[0]!

    expect(first).toMatchObject({ version: Date.parse(at('02')), reasons: ['assigned'] })

    asana.stories.get('11')!.push(comment('1002', at('03')))
    asana.tasks.set('1', [fakeTask('11', { modified_at: at('03') })])
    const second = (await later()).items[0]!

    expect(second).toMatchObject({
      version: Date.parse(at('03')),
      at: at('03'),
      person: OTHER.name,
      reasons: ['assigned', 'comment'],
    })
  })

  test('the person’s own comment and any other change do not', async () => {
    asana.stories.set('11', [assigned('1001', at('02'))])
    const before = (await list()).items[0]!

    asana.stories
      .get('11')!
      .push(comment('1002', at('03'), { created_by: { gid: ME, name: 'Ana Exemplo' } }), {
        gid: '1003',
        created_at: at('04'),
        resource_subtype: 'due_date_changed',
        created_by: OTHER,
      })
    asana.tasks.set('1', [fakeTask('11', { name: 'Outro nome', modified_at: at('04') })])
    const after = (await later()).items[0]!

    expect(after.version).toBe(before.version)
    expect(after.title).toBe('Outro nome')
  })

  const many = (count: number) => Array.from({ length: count }, (_, i) => fakeTask(`${100 + i}`))

  test('a changed task is read at once, and ten others that did not change', async () => {
    const tasks = many(30)

    asana.tasks.set('1', tasks)
    await list()
    expect(asana.storyReads()).toBe(30)
    asana.calls.length = 0
    asana.tasks.set('1', [...tasks.slice(0, -1), fakeTask('129', { modified_at: at('05') })])
    await later()
    expect(asana.storyReads()).toBe(1 + MAX_REREADS)
    expect(asana.paths()).toContain('/api/1.0/tasks/129/stories')
  })

  for (const [count, rounds] of [
    [10, 1],
    [40, 4],
    [100, 10],
  ] as const) {
    test(`with ${count} tasks a comment that changes nothing else shows within ${rounds} reads`, async () => {
      asana.tasks.set('1', many(count))
      let listing = await list()

      while (listing.coverage !== 'complete') listing = await later()
      let slowest = 0

      for (let task = 0; task < count; task++) {
        const gid = `${100 + task}`

        asana.stories.set(gid, [comment(`${9000 + task}`, at('10'))])
        let reads = 0

        do {
          listing = await later()
          reads++
        } while (!listing.items.find(({ ref }) => ref === `1:${gid}`)?.reasons.includes('comment'))
        slowest = Math.max(slowest, reads)
      }
      expect(slowest).toBeLessThanOrEqual(rounds)
    })
  }

  test('title, project, date and link follow the task even when its change date does not', async () => {
    asana.tasks.set('1', [fakeTask('11', { projects: [{ name: 'Antigo' }] })])
    await list()
    asana.tasks.set('1', [
      fakeTask('11', {
        name: 'Outro nome',
        projects: [{ name: 'Novo' }],
        due_on: '2027-01-09',
        permalink_url: 'https://app.asana.com/0/9/11',
      }),
    ])

    expect((await later()).items[0]).toMatchObject({
      title: 'Outro nome',
      place: 'Novo',
      due: { date: '2027-01-09' },
      url: 'https://app.asana.com/0/9/11',
    })
  })

  test('a story sent twice is one story', async () => {
    const twice = comment('1002', at('03'))

    asana.stories.set('11', [twice, twice])
    const { entries } = await asanaProvider.context(access(), '1:11', deps)

    expect(entries.map(({ id }) => id)).toEqual(['1002'])
  })
})

describe('aceite: comentário removido', () => {
  test('it leaves the row and the conversation', async () => {
    asana.stories.set('11', [
      assigned('1001', '2026-12-02T10:00:00.000Z'),
      comment('1002', '2026-12-03T10:00:00.000Z'),
    ])
    expect((await list()).items[0]?.person).toBe(OTHER.name)

    asana.stories.set('11', [assigned('1001', '2026-12-02T10:00:00.000Z')])
    asana.tasks.set('1', [fakeTask('11', { modified_at: '2026-12-04T10:00:00.000Z' })])
    const item = (await later()).items[0]!

    expect(item.person).toBeUndefined()
    expect(item.reasons).toEqual(['assigned'])
    expect(item.version).toBe(Date.parse('2026-12-02T10:00:00.000Z'))
    expect((await asanaProvider.context(access(), '1:11', deps)).entries).toEqual([])
  })
})

describe('aceite: conta trocada', () => {
  test('nothing kept of one authorization answers for another', async () => {
    await list()
    asana.tasks.set('1', [fakeTask('99', { name: 'Da outra conta' })])
    const other = await asanaProvider.list(access({ generation: 2 }), deps)

    expect(titles(other.items)).toEqual(['Da outra conta'])
  })

  test('forget drops what was kept of a removed account', async () => {
    await list()
    asana.tasks.set('1', [])
    expect((await list()).items).toHaveLength(1)
    await asanaProvider.forget!('conta-1')
    expect((await list()).items).toEqual([])
  })

  test('within the minute the kept answer is given, and once for all who ask', async () => {
    await Promise.all([list(), list()])
    const asked = asana.calls.length

    await list()
    expect(asana.calls).toHaveLength(asked)
    expect(asana.paths().filter((path) => path === '/api/1.0/workspaces')).toHaveLength(1)
  })
})

describe('aceite: plano sem busca', () => {
  test('neither the paid search nor notifications are ever asked', async () => {
    asana.failures.set('/search', { status: 402 })
    asana.stories.set('11', [comment('1001', '2026-12-02T10:00:00.000Z')])
    expect((await list()).coverage).toBe('complete')
    await asanaProvider.context(access(), '1:11', deps)

    expect(asana.paths().filter((path) => /search|notifications/u.test(path))).toEqual([])
    const tasks = asana.calls.find(({ url }) => url.pathname === '/api/1.0/tasks')!.url

    expect(tasks.searchParams.get('assignee')).toBe('me')
    expect(tasks.searchParams.get('completed_since')).toBe('now')
  })
})
