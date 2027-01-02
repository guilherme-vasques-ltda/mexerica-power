import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createSendJournal } from './journal.ts'

test('a spent approval blocks another attempt and survives restart without its contents', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'corner-send-'))
  const scope = { account: 'fixture', server: 'fixture' }
  const journal = createSendJournal(root, scope)

  t.after(() => rm(root, { recursive: true, force: true }))
  assert.equal(await journal.remaining(), null)
  await journal.begin()
  assert.equal(await createSendJournal(root, scope).remaining(), 'not-sent')
  await assert.rejects(journal.begin(), { code: 'EEXIST' })
  await journal.beforeBody()
  assert.equal(await createSendJournal(root, scope).remaining(), 'unconfirmed')
  assert.equal(await createSendJournal(root, { ...scope, account: 'other' }).remaining(), null)
  await journal.dismiss()
  assert.equal(await journal.remaining(), null)
})
