import { expect, test } from 'bun:test'

import { createPersonalTasksService } from '../personal-tasks/store'

import { personalAreasToolModule } from '.'

import type { Services } from './run-shared'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

type Task = { id: string; title: string; notes?: string; priority: string; due?: object }

const context = (turnKey: string, change: object = {}) =>
  ({
    userId: 'owner',
    teamId: 'team',
    sessionId: 'chat',
    turnOrigin: 'user',
    locale: 'pt-BR',
    turnKey,
    ...change,
  }) as PreviewToolContext

/** One saved list per person, as the real store keys it. */
function areas() {
  const saved = new Map<string, unknown>()
  const store = {
    read: (key: string) => Promise.resolve(saved.get(key) ?? null),
    commit: (_owner: unknown, key: string, _revision: unknown, next: unknown) => {
      saved.set(key, next)

      return Promise.resolve(true)
    },
  }
  const services = {
    tasks: createPersonalTasksService(store as never, 'synthetic-key'),
  } as unknown as Services
  let turns = 0

  return async (tool: string, args: object, change: object = {}, turn = true) => {
    const ctx = context(`run-tasks-${String((turns += 1))}-${crypto.randomUUID()}`, change)
    const module = await personalAreasToolModule(ctx, {
      turn: () => Promise.resolve(turn),
      area: () => true,
      services: () => services,
      autosave: () => Promise.resolve(true),
    })

    return module.handlers(ctx)[tool]?.(args as never)
  }
}

const tasksOf = (result: unknown) =>
  (result as { structuredContent: { tasks: Task[] } }).structuredContent.tasks

test('list, create, then edit only what was asked; the rest of the task stays', async () => {
  const call = areas()

  await call('personal_task_create', {
    title: 'Ligar para o contador',
    notes: 'Levar o recibo',
    date: '2026-12-28',
    time: '09:00',
    timeZone: 'America/Sao_Paulo',
  })
  const [task] = tasksOf(await call('personal_tasks_list', { query: 'contador' }))

  expect(task).toMatchObject({ notes: 'Levar o recibo', priority: 'none' })
  const moved = await call('personal_task_update', { id: task!.id, date: '2026-12-29' })

  expect(moved?.isError).toBeUndefined()
  expect(moved?.structuredContent).toMatchObject({
    edited: {
      id: task!.id,
      changes: [{ field: 'due', from: '2026-12-28 09:00', to: '2026-12-29 09:00' }],
    },
  })
  await call('personal_task_update', { id: task!.id, title: 'Ligar para a Ana', priority: 'high' })
  await call('personal_task_update', { id: task!.id, time: null })
  expect(tasksOf(await call('personal_tasks_list', {}))).toEqual([
    {
      id: task!.id,
      title: 'Ligar para a Ana',
      notes: 'Levar o recibo',
      priority: 'high',
      due: { date: '2026-12-29' },
      list: 'Inbox',
    },
  ] as never)
  await call('personal_task_update', { id: task!.id, date: null })
  expect(tasksOf(await call('personal_tasks_list', {}))[0]?.due).toBeUndefined()
  expect(
    (await call('personal_task_update', { id: task!.id, title: 'Ligar para a Ana' }))
      ?.structuredContent,
  ).toHaveProperty('unchanged')
})

test('two tasks that fit come back apart, and a call that does not name one changes neither', async () => {
  const call = areas()

  await call('personal_task_create', { title: 'Pagar boleto', date: '2026-12-28' })
  await call('personal_task_create', { title: 'Pagar boleto', date: '2027-01-28' })
  const before = tasksOf(await call('personal_tasks_list', { query: 'boleto' }))

  expect(new Set(before.map(({ id }) => id)).size).toBe(2)
  for (const unclear of [
    { title: 'Pagar boleto', date: '2026-12-30' },
    { id: 'Pagar boleto', date: '2026-12-30' },
    { id: before[0]!.id },
    { id: before[0]!.id, time: '09:00' },
    { id: before[0]!.id, date: null, time: '09:00', timeZone: 'America/Sao_Paulo' },
  ])
    expect((await call('personal_task_update', unclear))?.isError).toBe(true)
  expect(tasksOf(await call('personal_tasks_list', { query: 'boleto' }))).toEqual(before)
})

test('no access: another person, a turn that is not the owner’s, and an unknown task', async () => {
  const call = areas()

  await call('personal_task_create', { title: 'Consulta' })
  const [task] = tasksOf(await call('personal_tasks_list', {}))
  const edit = { id: task!.id, title: 'Trocado' }

  expect((await call('personal_task_update', edit, { userId: 'mate' }))?.isError).toBe(true)
  expect((await call('personal_task_update', edit, { teamId: 'other' }))?.isError).toBe(true)
  expect(tasksOf(await call('personal_tasks_list', {}, { userId: 'mate' }))).toEqual([])
  for (const [tool, args] of [
    ['personal_tasks_list', {}],
    ['personal_task_create', { title: 'x' }],
    ['personal_task_update', edit],
  ] as const)
    expect((await call(tool, args, {}, false))?.isError).toBe(true)
  expect((await call('personal_task_update', { ...edit, id: crypto.randomUUID() }))?.isError).toBe(
    true,
  )
  expect(tasksOf(await call('personal_tasks_list', {}))[0]?.title).toBe('Consulta')
})

test('nothing here deletes, completes, archives or moves a task', async () => {
  const call = areas()

  await call('personal_task_create', { title: 'Fica' })
  const [task] = tasksOf(await call('personal_tasks_list', {}))

  for (const gone of ['personal_task_delete', 'personal_task_complete', 'personal_task_archive'])
    expect(await call(gone, { id: task!.id })).toBeUndefined()
  for (const extra of [{ kind: 'item.delete' }, { completed: true }, { listId: 'x' }])
    expect(
      (await call('personal_task_update', { id: task!.id, title: 'x', ...extra }))?.isError,
    ).toBe(true)
  expect(tasksOf(await call('personal_tasks_list', {}))).toHaveLength(1)
})
