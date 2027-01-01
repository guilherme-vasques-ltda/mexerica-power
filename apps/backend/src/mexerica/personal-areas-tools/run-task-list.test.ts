import { expect, test } from 'bun:test'

import { config } from '@/config'

import { listTasks } from './run-task-list'

import type { Services } from './run-shared'

type Row = {
  title: string
  notes?: string
  completedAt?: string
  archivedAt?: string
  type?: string
  due?: object
}
function list(items: Row[], query?: string, blocks: object[] = []) {
  const snapshot = () =>
    Promise.resolve({
      lists: [],
      items: items.map((item, i) => ({
        id: String(i),
        listId: 'inbox',
        priority: 'none',
        ...item,
      })),
      blocks,
    })

  return listTasks(
    { userId: 'person', teamId: 'team', server: 'https://example.invalid' },
    { query },
    { tasks: { snapshot } } as unknown as Services,
  ) as Promise<{ tasks: Row[]; more: boolean; incomplete?: boolean }>
}

test('a title takes priority over any notes and ignores accents and closed items', async () => {
  const result = await list(
    [
      { title: 'Renovação', notes: 'Reunião' },
      { title: 'Reunião final', notes: 'Trazer a ata' },
      { title: 'Reunião antiga', archivedAt: '2026-01-01' },
      { title: 'Reunião feita', completedAt: '2026-01-02' },
    ],
    'reuniao',
  )

  expect(result.tasks).toHaveLength(1)
  expect(result.tasks[0]).toMatchObject({ title: 'Reunião final', notes: 'Trazer a ata' })
  expect(result.more).toBe(false)
})

test('a specific query can recover a late note without offering a truncated replacement', async () => {
  const notes = `${'Texto. '.repeat(170)} Separar o comprovante da inscrição.`
  const result = await list([{ title: 'Congresso', notes }], 'inscricao')
  const row = result.tasks[0]

  expect(row).toMatchObject({
    notesExcerpt: expect.stringContaining('inscrição'),
    hasNotes: true,
    clipped: true,
  })
  expect(row).not.toHaveProperty('notes')
  expect(JSON.stringify(result)).not.toContain(notes)
})

test('unfiltered and broad questions omit notes and a hidden secret cannot reach a clip', async () => {
  const rows = [{ title: 'Lembrete', notes: `senha: ficticia\n${'a'.repeat(400)} inscrição` }]

  expect((await list(rows)).tasks[0]).toMatchObject({ hasNotes: true })
  expect((await list(rows)).tasks[0]).not.toHaveProperty('notes')
  expect((await list(rows, 'a')).tasks).toHaveLength(0)
  const result = await list(rows, 'inscricao')

  expect(result.incomplete).toBe(true)
  expect(JSON.stringify(result)).not.toMatch(/inscrição|ficticia/u)
})

test('limits filtered tasks and preserves a timed appointment and its open reserved block', async () => {
  const previous = config.mexericaPersonalTasks.blocks
  const due = {
    date: '2026-12-30',
    time: '14:00',
    zone: 'America/Sao_Paulo',
    instant: '2026-12-30T17:00:00Z',
  }
  const block = { ...due, taskId: '0', minutes: 25, status: 'open' }

  try {
    config.mexericaPersonalTasks.blocks = true
    const result = await list(
      [
        { title: 'Feira', type: 'appointment', due },
        ...Array.from({ length: 5 }, () => ({ title: 'Feira livre' })),
      ],
      'feira',
      [block, { ...block, status: 'done' }],
    )

    expect(result.more).toBe(true)
    expect(result.tasks).toHaveLength(5)
    expect(result.tasks[0]).toMatchObject({
      type: 'appointment',
      due,
      reserved: [{ date: due.date, time: due.time, timeZone: due.zone, minutes: 25 }],
    })
  } finally {
    Object.assign(config.mexericaPersonalTasks, { blocks: previous })
  }
})

test('a shared title never sends multiple task notes to the model', async () => {
  const result = await list(
    [
      { title: 'Atender Ana', notes: 'one' },
      { title: 'Atender Bia', notes: 'two' },
    ],
    'atender',
  )

  expect(result.tasks).toHaveLength(2)
  for (const task of result.tasks) {
    expect(task).toMatchObject({ hasNotes: true })
    expect(task.notes).toBeUndefined()
  }
})
