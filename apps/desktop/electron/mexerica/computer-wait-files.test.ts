import assert from 'node:assert/strict'
import test from 'node:test'

import { freeName, withDraftFiles } from './computer-wait-files.ts'

test('restored files keep their names, never a path, and never overwrite each other', () => {
  const taken = new Set<string>()

  assert.equal(freeName(taken, 'relatório.pdf'), 'relatório.pdf')
  assert.equal(freeName(taken, 'Relatório.PDF'), 'Relatório (2).PDF')
  assert.equal(freeName(taken, '../../etc/passwd'), 'passwd')
  assert.equal(freeName(taken, '.bashrc'), 'bashrc')
  assert.equal(freeName(taken, '..'), 'attachment')
})

test('a draft without files comes back as it is, with nothing fetched', async () => {
  const draft = {
    sourceWaitId: 'w1',
    status: 'expired' as const,
    text: 'oi',
    attachments: [],
    automaticSend: false as const,
  }

  assert.equal(await withDraftFiles(draft, 'team'), draft)
  const unscoped = { ...draft, attachments: [{ groupId: 'a'.repeat(24), files: [] }] }

  assert.equal(await withDraftFiles(unscoped, undefined), unscoped)
})
