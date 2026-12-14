import assert from 'node:assert/strict'
import { test } from 'node:test'

import { taskPageSections } from '../../components/sidebar/task-page-sections.ts'

import { PROJECTS_AREA_ROW } from './sidebar.ts'

import type { Item } from '../../components/sidebar/types'

test('the Projects row leads Tasks, above waiting and recent work', () => {
  const rows: Item[] = [
    { key: 'a', label: 'a', enabled: true, task: true, lastActiveAt: '2026-12-14T03:00:00Z' },
    { key: 'b', label: 'b', enabled: true, task: true, dot: 'waiting' },
    { key: 'p', label: 'Mexerica', enabled: true, project: true },
    { key: PROJECTS_AREA_ROW, label: 'Projects', enabled: true },
  ]
  const [tasks] = taskPageSections(rows)

  assert.equal(tasks?.items[0]?.key, PROJECTS_AREA_ROW)
  assert.equal(tasks?.items.filter((item) => item.key === PROJECTS_AREA_ROW).length, 1)
  assert.deepEqual(
    taskPageSections(rows.slice(0, 3))[0]
      ?.items.map((item) => item.key)
      .sort(),
    ['a', 'b', 'p'],
  )
})
