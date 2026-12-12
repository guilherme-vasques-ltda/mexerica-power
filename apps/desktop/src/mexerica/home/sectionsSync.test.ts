import assert from 'node:assert/strict'
import { test } from 'node:test'

import { SectionsConflict } from './sectionsIo.ts'
import { createSectionsSync } from './sectionsSync.ts'

import type { BotSection, BotSectionsSnapshot } from './sections.ts'

const section = (id: string, sessionIds: string[] = []): BotSection => ({
  id,
  name: id,
  collapsed: false,
  sessionIds,
})
const snap = (sections: BotSection[], revision: number): BotSectionsSnapshot => ({
  sections,
  revision,
  updatedAt: null,
})

function setup(put: (revision: number, sections: BotSection[]) => Promise<BotSectionsSnapshot>) {
  const shown: BotSectionsSnapshot[] = []
  const failures: boolean[] = []
  const sync = createSectionsSync(
    { put, get: () => Promise.reject(new Error('offline')) },
    (next) => shown.push(next),
    (conflict) => failures.push(conflict),
  )

  return { sync, shown, failures }
}

test('a change shows at once and is saved after the ones before it, each on the last revision', async () => {
  const revisions: number[] = []
  const { sync, shown } = setup((revision, sections) => {
    revisions.push(revision)

    return Promise.resolve(snap(sections, revision + 1))
  })

  sync.receive(snap([section('a', ['x']), section('b')], 1))
  const first = sync.edit({ kind: 'move', sessionId: 'x', sectionId: 'b' })
  const second = sync.edit({ kind: 'setCollapsed', id: 'b', collapsed: true })

  assert.deepEqual(shown[0].sections[1].sessionIds, ['x'])
  assert.equal(shown[1].sections[1].collapsed, true)
  await Promise.all([first, second])
  assert.deepEqual(revisions, [1, 2])
  assert.equal(shown.at(-1)?.revision, 3)
})

test('a change that cannot be saved goes back to the server’s list and is announced', async () => {
  const { sync, shown, failures } = setup(() => Promise.reject(new Error('down')))

  sync.receive(snap([section('a', ['x']), section('b')], 1))
  await sync.edit({ kind: 'move', sessionId: 'x', sectionId: 'b' })
  assert.deepEqual(
    shown.at(-1)?.sections.map((entry) => entry.sessionIds),
    [['x'], []],
  )
  assert.deepEqual(failures, [false])
})

test('a conflict that cannot be redone is announced as one', async () => {
  const { sync, failures } = setup(() => Promise.reject(new SectionsConflict()))

  sync.receive(snap([section('a')], 1))
  await sync.edit({ kind: 'delete', id: 'a' })
  assert.deepEqual(failures, [true])
})

test('a read that was in flight while a save landed does not bring an older list back', async () => {
  const { sync } = setup((revision, sections) => Promise.resolve(snap(sections, revision + 1)))

  sync.receive(snap([section('a')], 1))
  await sync.edit({ kind: 'rename', id: 'a', name: 'Novo' })
  assert.equal(sync.receive(snap([section('a')], 1)).sections[0].name, 'Novo')
})

test('with nothing read yet a change is not made', async () => {
  const { sync, shown } = setup(() => Promise.reject(new Error('never')))

  assert.equal(sync.ready(), false)
  await sync.edit({ kind: 'delete', id: 'a' })
  assert.deepEqual(shown, [])
})
