import assert from 'node:assert/strict'
import test from 'node:test'

import { createUnsavedChanges, unsavedChanges } from './unsavedChanges.ts'
import { createWorkspaceState, teamScopeOf } from '../app/workspace/store/workspaceState.ts'
import { createWorkspaceStore } from '../app/workspace/store/workspaceStore.ts'

function editor(paneId: string, save: () => Promise<boolean> = async () => true) {
  let dirty = true

  return {
    paneId,
    dirty: () => dirty,
    pending: () => null,
    save,
    discard: () => {
      dirty = false
    },
  }
}

const tick = () => new Promise<void>((done) => setImmediate(done))

test('clean navigation is synchronous and a scoped review continues at most once', () => {
  const guard = createUnsavedChanges()
  const draft = editor('a')
  let moved = 0

  guard.register(draft)
  guard.leave(
    () => moved++,
    (entry) => entry.paneId === 'b',
  )
  assert.equal(moved, 1)
  guard.leave(() => moved++)
  guard.leave(() => {
    moved += 10
  })
  guard.decide('keep')
  assert.equal(moved, 1)
  assert.equal(draft.dirty(), true)
  guard.leave(() => moved++)
  guard.decide('discard')
  guard.decide('discard')
  assert.equal(moved, 2)
  assert.equal(draft.dirty(), false)
})

test('save and leave awaits a save and keeps navigation blocked after failure', async () => {
  const guard = createUnsavedChanges()
  let complete!: (ok: boolean) => void
  const draft = editor(
    'a',
    () =>
      new Promise((resolve) => {
        complete = resolve
      }),
  )
  let moved = 0

  guard.register(draft)
  for (const result of [false, true]) {
    guard.leave(() => moved++)
    guard.decide('save')
    assert.equal(guard.snapshot()?.busy, true)
    assert.equal(moved, 0)
    complete(result)
    await tick()
    assert.equal(moved, Number(result))
    assert.equal(guard.snapshot(), null)
  }
})

test('leaving during a pending save waits and does not ask a second time on success', async () => {
  const guard = createUnsavedChanges()
  let complete!: (ok: boolean) => void
  const task = new Promise<boolean>((resolve) => {
    complete = resolve
  })
  const draft = { ...editor('a'), pending: () => task }
  let moved = false

  guard.register(draft)
  guard.leave(() => {
    moved = true
  })
  assert.equal(guard.snapshot()?.busy, true)
  assert.equal(moved, false)
  complete(true)
  await tick()
  assert.equal(moved, true)
  assert.equal(guard.snapshot(), null)
})

test('a later window can veto a quit without discarding earlier windows’ drafts', async () => {
  const guard = createUnsavedChanges()
  const draft = editor('a')

  guard.register(draft)
  const review = guard.prepare()

  guard.decide('discard')
  const finish = await review

  assert.ok(finish)
  assert.equal(draft.dirty(), true)
  assert.equal(guard.snapshot()?.busy, true)
  finish(false)
  assert.equal(draft.dirty(), true)
  const again = guard.prepare()

  guard.decide('discard')
  const commit = await again

  assert.ok(commit)
  commit(true)
  assert.equal(draft.dirty(), false)
})

test('workspace switches guard a pane and team switches review all panes in one step', () => {
  const a = 'aaaaaaaaaaaaaaaaaaaaaaaa'
  const b = 'bbbbbbbbbbbbbbbbbbbbbbbb'
  const store = createWorkspaceStore(
    {
      ...createWorkspaceState(),
      teamsKnown: true,
      teamScope: teamScopeOf(a),
      sessionId: 'original',
    },
    undefined,
    'a',
  )
  const left = editor('a')
  const right = editor('b')
  const offLeft = unsavedChanges.register(left)
  const offRight = unsavedChanges.register(right)

  try {
    store.actions.selectSession('another')
    assert.equal(store.getState().sessionId, 'original')
    // A background metadata write while the dialog is open is still applied.
    store.actions.setSessionReadOnly(true)
    assert.equal(store.getState().sessionReadOnly, true)
    unsavedChanges.decide('keep')
    assert.equal(store.getState().sessionId, 'original')

    store.actions.switchTeam(b)
    assert.equal(unsavedChanges.snapshot()?.editors.length, 2)
    assert.equal(store.getState().teamScope?.teamId, a)
    unsavedChanges.decide('discard')
    assert.equal(store.getState().teamScope?.teamId, b)
    assert.equal(store.getState().sessionId, null)
    assert.equal(left.dirty(), false)
    assert.equal(right.dirty(), false)
  } finally {
    unsavedChanges.decide('keep')
    offLeft()
    offRight()
  }
})
