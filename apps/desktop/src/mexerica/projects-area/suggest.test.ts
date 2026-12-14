import assert from 'node:assert/strict'
import { test } from 'node:test'

import { suggestGroup } from './suggest.ts'

import type { AreaGroupView, AreaTask } from './model.ts'

const task = (ref: string, title: string, extra: Partial<AreaTask> = {}): AreaTask => ({
  ref,
  title,
  state: 'done',
  who: 'Nina',
  lastActivityAt: null,
  source: 'native',
  own: true,
  ...extra,
})
const loose = (...tasks: AreaTask[]): AreaGroupView[] => [
  { id: 'g1', name: 'Front end', tasks: [] },
  { id: null, name: 'Loose', tasks },
]

test('two or more of the person’s loose tasks sharing a word make the suggestion', () => {
  const found = suggestGroup(
    loose(
      task('task:a', 'Avisos por e-mail'),
      task('task:b', 'Ajustar os avisos do celular'),
      task('task:c', 'Melhorar a busca'),
    ),
  )

  assert.equal(found?.name, 'Avisos')
  assert.deepEqual(
    found?.tasks.map((t) => t.ref),
    ['task:a', 'task:b'],
  )
})

test('work from another service, someone else’s tasks and grouped ones never take part', () => {
  const views = loose(
    task('task:a', 'Avisos por e-mail'),
    task('capy:c:t', 'Avisos no Capy', { source: 'capy', own: undefined }),
    task('task:b', 'Avisos do time', { own: false }),
  )

  views[0]!.tasks.push(task('task:g', 'Avisos antigos'))
  assert.equal(suggestGroup(views), null)
})

test('a dismissed suggestion, a name already taken or common words suggest nothing', () => {
  const views = loose(task('task:a', 'Avisos por e-mail'), task('task:b', 'Novos avisos'))
  const first = suggestGroup(views)!

  assert.equal(suggestGroup(views, new Set([first.key])), null)
  views[0]!.name = 'avisos'
  assert.equal(suggestGroup(views), null)
  assert.equal(
    suggestGroup(loose(task('task:a', 'Ajustar a tela'), task('task:b', 'Ajustar outra tela'))),
    null,
  )
})
