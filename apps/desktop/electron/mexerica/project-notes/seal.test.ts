import assert from 'node:assert/strict'
import { test } from 'node:test'

import { newNoteKey, noteAad, openNote, sealNote } from './seal.ts'

import type { NoteBinding } from './seal.ts'

const binding: NoteBinding = {
  teamId: 't1',
  projectId: '00000000-0000-4000-8000-000000000001',
  entryId: '00000000-0000-4000-8000-000000000002',
  authorId: 'u1',
  version: 1,
  keyId: 'key-0001',
  kind: 'note',
}

test('a sealed note opens only with the same key and every bound field', () => {
  const key = newNoteKey()
  const sealed = sealNote(key, binding, 'Só eu: o deploy é às sextas.')

  assert.equal(openNote(key, binding, sealed), 'Só eu: o deploy é às sextas.')
  assert.equal(openNote(newNoteKey(), binding, sealed), null)
  const changes: Partial<NoteBinding>[] = [
    { teamId: 't2' },
    { projectId: '00000000-0000-4000-8000-000000000009' },
    { entryId: '00000000-0000-4000-8000-000000000009' },
    { authorId: 'u2' },
    { version: 2 },
    { keyId: 'key-0002' },
    { kind: 'decision' },
  ]

  for (const change of changes) assert.equal(openNote(key, { ...binding, ...change }, sealed), null)
})

test('every write takes a fresh nonce, and the associated data is canonical', () => {
  const key = newNoteKey()
  const a = sealNote(key, binding, 'x')
  const b = sealNote(key, binding, 'x')

  assert.notEqual(a.nonce, b.nonce)
  assert.notEqual(a.ciphertext, b.ciphertext)
  assert.equal(Buffer.from(a.nonce, 'base64').length, 12)
  assert.equal(a.alg, 'A256GCM')
  // A separator inside one field cannot shift bytes into the next one.
  assert.notDeepEqual(
    noteAad({ ...binding, teamId: 'a","b', authorId: 'c' }),
    noteAad({ ...binding, teamId: 'a', authorId: 'b","c' }),
  )
})

test('changed bytes or a short nonce read as unreadable, never throw', () => {
  const key = newNoteKey()
  const sealed = sealNote(key, binding, 'texto')
  const bytes = Buffer.from(sealed.ciphertext, 'base64')

  bytes[0] ^= 1
  assert.equal(openNote(key, binding, { ...sealed, ciphertext: bytes.toString('base64') }), null)
  assert.equal(openNote(key, binding, { ...sealed, nonce: 'AAAA' }), null)
})
