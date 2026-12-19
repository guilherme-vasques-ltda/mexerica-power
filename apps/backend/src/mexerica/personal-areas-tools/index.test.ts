import { expect, test } from 'bun:test'

import { MAX_CREATES_PER_TURN, PERSONAL_AREA_TOOLS, personalAreasToolModule } from '.'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const ctx = {
  userId: 'owner',
  teamId: 'team',
  sessionId: 'chat',
  turnKey: 'turn',
  turnOrigin: 'user',
  locale: 'pt-BR',
} as PreviewToolContext
const open = () => Promise.resolve(true)
const names = (module: { definitions: readonly unknown[] }) =>
  module.definitions.map((d) => (d as { name: string }).name)
const text = (result: { content: { text: string }[] }) => result.content[0]?.text ?? ''

test('the same list in every turn; outside the person’s private turn every call is refused', async () => {
  const closed = await personalAreasToolModule(ctx, {
    turn: () => Promise.resolve(false),
    area: () => true,
    run: { personal_tasks_list: () => Promise.resolve({ tasks: [] }) },
  })
  const open = await personalAreasToolModule(ctx, {
    turn: () => Promise.resolve(true),
    area: () => true,
  })

  expect(names(closed)).toEqual(names(open))
  expect(names(closed)).toHaveLength(Object.keys(PERSONAL_AREA_TOOLS).length)
  expect((await closed.handlers(ctx).personal_tasks_list?.({}))?.isError).toBe(true)
})

test('an area that is off hides its tools; the rest stay', async () => {
  const module = await personalAreasToolModule(ctx, {
    turn: open,
    area: (_, area) => area !== 'notes',
  })

  expect(names(module).sort((a, b) => a.localeCompare(b))).toEqual(
    Object.entries(PERSONAL_AREA_TOOLS)
      .filter(([, area]) => area !== 'notes')
      .map(([name]) => name)
      .sort((a, b) => a.localeCompare(b)),
  )
  const none = await personalAreasToolModule(ctx, { turn: open, area: () => false })

  expect(none.definitions).toEqual([])
})

test('creates for the turn’s own owner only and returns what was saved', async () => {
  const seen: unknown[] = []
  const module = await personalAreasToolModule(ctx, {
    turn: open,
    area: () => true,
    run: {
      personal_task_create: (owner, data) => {
        seen.push([owner.teamId, owner.userId, data])

        return Promise.resolve({ created: { area: 'tasks', id: 'x', title: data.title } })
      },
    },
  })
  const handler = module.handlers(ctx).personal_task_create

  const result = await handler?.({
    label: 'Criar lembrete',
    title: 'Comprar pão',
    date: '2026-12-18',
  })

  expect(result?.isError).toBeUndefined()
  expect(result?.structuredContent).toEqual({
    created: { area: 'tasks', id: 'x', title: 'Comprar pão' },
  })
  expect(seen).toEqual([
    ['team', 'owner', { label: 'Criar lembrete', title: 'Comprar pão', date: '2026-12-18' }],
  ])
})

test('invalid arguments, a time without a zone and another turn are refused', async () => {
  const module = await personalAreasToolModule(ctx, {
    turn: open,
    area: () => true,
    run: { personal_task_create: () => Promise.resolve({}) },
  })
  const create = module.handlers(ctx).personal_task_create

  expect((await create?.({ title: '' }))?.isError).toBe(true)
  expect((await create?.({ title: 'x', time: '09:00' }))?.isError).toBe(true)
  expect((await create?.({ title: 'x', date: '2026-12-18', time: '09:00' }))?.isError).toBe(true)
  expect((await create?.({ title: 'x', ownerId: 'someone' }))?.isError).toBe(true)
  expect(module.handlers({ ...ctx, turnKey: 'other' })).toEqual({})
  expect(module.handlers({ ...ctx, userId: 'mate' })).toEqual({})
})

test('the turn is checked again on every call', async () => {
  let live = true
  const module = await personalAreasToolModule(
    { ...ctx, turnKey: 'recheck' },
    {
      turn: () => Promise.resolve(live),
      area: () => true,
      run: { personal_note_create: () => Promise.resolve({ created: {} }) },
    },
  )
  const create = module.handlers({ ...ctx, turnKey: 'recheck' }).personal_note_create

  live = false
  const result = await create?.({ body: 'ideia' })

  expect(result?.isError).toBe(true)
  expect(text(result as never)).toContain('private chat')
})

test(`at most ${MAX_CREATES_PER_TURN} new items per message`, async () => {
  const turn = { ...ctx, turnKey: 'cap' }
  const module = await personalAreasToolModule(turn, {
    turn: open,
    area: () => true,
    run: {
      personal_person_create: () => Promise.resolve({ created: {} }),
      personal_people_find: () => Promise.resolve({ people: [] }),
    },
  })
  const handlers = module.handlers(turn)

  for (let i = 0; i < MAX_CREATES_PER_TURN; i += 1)
    expect((await handlers.personal_person_create?.({ name: `P${i}` }))?.isError).toBeUndefined()
  expect((await handlers.personal_person_create?.({ name: 'extra' }))?.isError).toBe(true)
  expect((await handlers.personal_people_find?.({}))?.isError).toBeUndefined()
})

test('a task, a contact and a note reach the real area services as valid operations', async () => {
  const { createPersonalTasksService } = await import('../personal-tasks/store')
  const { createPersonalPeopleService } = await import('../personal-people/store')
  const { RUN } = await import('.')
  const memory = <T>() => {
    let state: T | null = null

    return {
      read: () => Promise.resolve(state),
      commit: (_o: unknown, _k: unknown, _r: unknown, next: T) => {
        state = next

        return Promise.resolve(true)
      },
    }
  }
  const notes: unknown[] = []
  const store = {
    tasks: createPersonalTasksService(memory() as never, 'synthetic-key'),
    people: createPersonalPeopleService(memory() as never, 'synthetic-key'),
    notes: {
      list: () => Promise.resolve([]),
      search: () => Promise.resolve([]),
      read: () => Promise.reject(new Error('not read here')),
      apply: (_: unknown, command: unknown) => {
        notes.push(command)

        return Promise.resolve({ id: 'n', rev: 1 })
      },
    },
  }
  const owner = { server: 'synthetic-server', teamId: 'team', userId: 'owner' }

  await RUN.personal_task_create(
    owner,
    { title: 'Comprar pão', date: '2026-12-18', time: '08:00', timeZone: 'America/Sao_Paulo' },
    store,
  )
  await RUN.personal_task_create(owner, { title: 'Ligar para a Ana' }, store)
  const listed = (await RUN.personal_tasks_list(owner, {}, store)) as {
    tasks: { title: string; due?: { date: string; time?: string } }[]
  }

  expect(listed.tasks.map((task) => [task.title, task.due?.date, task.due?.time])).toEqual([
    ['Comprar pão', '2026-12-18', '08:00'],
    ['Ligar para a Ana', undefined, undefined],
  ])
  expect(
    ((await RUN.personal_tasks_list(owner, { query: 'ana' }, store)) as { tasks: unknown[] }).tasks,
  ).toHaveLength(1)
  await RUN.personal_person_create(owner, { name: 'Ana', relation: 'irmã' }, store, {
    autosave: true,
  })
  expect(await RUN.personal_people_find(owner, { query: 'irmã' }, store)).toMatchObject({
    people: [{ name: 'Ana', relation: 'irmã' }],
  })
  expect(
    await RUN.personal_note_create(owner, { body: 'Ideia para o fim de semana' }, store, {
      autosave: true,
    }),
  ).toMatchObject({ created: { area: 'notes', title: 'Ideia para o fim de semana' } })
  expect(notes).toMatchObject([
    { kind: 'note.create', fields: { body: 'Ideia para o fim de semana' } },
  ])
  await expect(
    RUN.personal_task_create(
      owner,
      { title: 'x', date: '2026-12-18', time: '08:00', timeZone: 'Not/AZone' },
      store,
    ),
  ).rejects.toThrow()
})
