import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'

import { localData } from './local.ts'

import type { Context } from './contract.ts'

function trial(t: test.TestContext) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'disposal-'))

  t.after(() => rmSync(root, { recursive: true, force: true }))
  const ctx: Context = {
    server: 'demo',
    owner: 'demo',
    actor: 'demo',
    team: 'team',
    bot: 'bot',
    device: 'desktop',
    runtime: 'local',
    conversation: 'demo',
    turn: 'demo',
    revision: 1,
    purpose: 'reading',
    supported: true,
    privateTurn: true,
    privateContinuity: true,
    sourceReady: true,
    permissions: ['read', 'preview', 'recover', 'save', 'correct', 'remove'],
    datasets: [
      {
        id: 'books',
        name: 'Books',
        source: 'fixture',
        unit: 'pages',
        labels: { a: 'First', b: 'Second' },
      },
    ],
  }
  const store = localData(root, () => ctx)
  const save = (key: string, value: number, expected = 0) =>
    store.tool.run(
      {
        op: expected ? 'correct' : 'save',
        dataset: 'books',
        key,
        date: '2026-12-15',
        expected,
        value,
      },
      new AbortController().signal,
    )

  return { root, ctx, store, save }
}

test('forty inserts and forty corrections invalidate old plans even when the row count is stable', async (t) => {
  for (let i = 0; i < 40; i++) {
    const { store, save } = trial(t)

    await save('a', 1)
    const first = store.disposal('books')

    await save('b', 2)
    assert.throws(() => first.confirm(true), /DISPOSAL_REVIEW_REQUIRED/)
    const next = store.disposal('books')

    assert.equal(next.count, 2)
    await save('b', 3, 1)
    assert.throws(() => next.confirm(true), /DISPOSAL_REVIEW_REQUIRED/)
    assert.deepEqual(
      store
        .records()
        .map((row) => row.value)
        .sort((a, b) => a - b),
      [1, 3],
    )
    assert.equal(store.disposal('books').version, next.version + 1)
  }
})

test('another process cannot write at the last authorization check and revocation preserves the rows', async (t) => {
  const { root, ctx, save, store } = trial(t)

  await save('a', 12)
  const file = join(root, readdirSync(root)[0])
  let armed = false
  let checks = 0
  let outcome = ''
  const owner = localData(root, () => {
    if (!armed || ++checks === 1) return ctx
    outcome = execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `
      import {DatabaseSync} from 'node:sqlite'
      const db=new DatabaseSync(process.argv[1])
      try{
        db.exec('BEGIN IMMEDIATE; UPDATE facts SET value=45; UPDATE state SET version=version+1; COMMIT')
        console.log('written')
      } catch(err) {
        if(err.errcode!==5) throw err
        console.log('busy')
      } finally {db.close()}
    `,
        file,
      ],
      { encoding: 'utf8' },
    ).trim()

    return { ...ctx, revision: 2 }
  })
  const plan = owner.disposal('books')

  armed = true
  assert.throws(() => plan.confirm(true))
  assert.equal(outcome, 'busy')
  assert.equal(store.records()[0].value, 12)
  assert.throws(() => plan.confirm(true))
  store.disposal('books').confirm(true)
  assert.deepEqual(readdirSync(root), [])
})

test('unversioned edits and a pending writer both require a fresh preview', async (t) => {
  const { root, store, save } = trial(t)

  await save('a', 11)
  const edited = store.disposal('books')
  const writer = new DatabaseSync(join(root, readdirSync(root)[0]))

  try {
    writer.exec('UPDATE facts SET value=13')
    assert.throws(() => edited.confirm(true))
    const pending = store.disposal('books')

    writer.exec('BEGIN IMMEDIATE; UPDATE facts SET value=14')
    assert.throws(() => pending.confirm(true))
    writer.exec('COMMIT')
    assert.throws(() => pending.confirm(true))
  } finally {
    writer.close()
  }
  assert.equal(store.records()[0].value, 14)
})
