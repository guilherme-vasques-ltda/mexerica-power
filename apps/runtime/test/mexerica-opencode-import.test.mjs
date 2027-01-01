// A 1.x conversation is opened only after OpenCode 2.x has brought it along.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'

import { openCodeImported } from '../image/mexerica/opencode-import.mjs'

function home(t) {
  const dir = mkdtempSync(join(tmpdir(), 'opencode-import-'))
  const data = join(dir, '.local', 'share', 'opencode')
  mkdirSync(data, { recursive: true })
  const database = new DatabaseSync(join(data, 'opencode.db'))
  t.after(() => {
    database.close()
    rmSync(dir, { recursive: true, force: true })
  })
  database.exec('create table kv (key text primary key, value text)')
  const phase = (value) =>
    database
      .prepare('insert or replace into kv values (?, ?)')
      .run('migration.v1-v2', JSON.stringify(value))

  return { env: { HOME: dir }, phase }
}

const took = async (env, limitMs) => {
  const started = Date.now()
  await openCodeImported(env, { limitMs, pollMs: 10 })

  return Date.now() - started
}

test('waits while the conversations are coming, and goes on once they are in', async (t) => {
  const { env, phase } = home(t)

  phase({ phase: 'sessions', cursor: 'ses_1' })
  setTimeout(() => phase({ phase: 'completed' }), 300)
  const ms = await took(env, 10_000)
  assert.ok(ms >= 250 && ms < 5_000, String(ms))
})

test('does not wait with nothing to bring, or with no database to read', async (t) => {
  const { env, phase } = home(t)

  assert.ok((await took(env, 10_000)) < 2_000)
  phase({ phase: 'completed' })
  assert.ok((await took(env, 10_000)) < 2_000)
  assert.ok((await took({ HOME: join(tmpdir(), 'no-opencode-here') }, 10_000)) < 2_000)
})

test('gives up at the limit', async (t) => {
  const { env, phase } = home(t)

  phase({ phase: 'sessions' })
  assert.ok((await took(env, 200)) >= 200)
})
