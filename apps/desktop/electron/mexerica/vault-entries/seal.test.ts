import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { openFile, openPart, sealFile, sealPart, unwrapEntryKey } from './seal.ts'

import type { Purpose } from './seal.ts'

type Part = { purpose: Purpose; revision: number; plain: string; sealed: string }
const vectors = JSON.parse(
  readFileSync(new URL('./seal-vectors.json', import.meta.url), 'utf8'),
) as {
  entryKey: string
  nonce: string
  userId: string
  id: string
  parts: Part[]
  file: { fileKey: string; object: string; plain: string; sealed: string }
  wrap: { recipientPrivateKey: string; wrapped: string }
}
const key = Buffer.from(vectors.entryKey, 'hex')
const nonce = Buffer.from(vectors.nonce, 'hex')
const bound = { userId: vectors.userId, id: vectors.id }

test('the pinned bytes every client seals and opens', () => {
  for (const part of vectors.parts) {
    assert.equal(
      sealPart(key, part.purpose, bound, part.revision, Buffer.from(part.plain), nonce),
      part.sealed,
    )
    assert.equal(
      openPart(key, part.purpose, bound, part.revision, part.sealed).toString('utf8'),
      part.plain,
    )
  }
})

test('the id in capitals opens nothing: every client seals with the lowercase id', () => {
  const [part] = vectors.parts

  assert.ok(part)
  assert.equal(vectors.id, vectors.id.toLowerCase())
  assert.throws(() =>
    openPart(
      key,
      part.purpose,
      { ...bound, id: vectors.id.toUpperCase() },
      part.revision,
      part.sealed,
    ),
  )
})

test('the pinned bytes of a document file', () => {
  const { fileKey, object, plain, sealed } = vectors.file
  const bound = { userId: vectors.userId, object }
  const key = Buffer.from(fileKey, 'hex')

  assert.equal(sealFile(key, bound, Buffer.from(plain), nonce).toString('base64'), sealed)
  assert.equal(openFile(key, bound, Buffer.from(sealed, 'base64')).toString('utf8'), plain)
  assert.throws(() =>
    openFile(key, { ...bound, object: object.toUpperCase() }, Buffer.from(sealed, 'base64')),
  )
})

test('the pinned entry key wrap opens for its recipient, and for that entry only', () => {
  const privateKey = Buffer.from(vectors.wrap.recipientPrivateKey, 'hex')

  assert.ok(unwrapEntryKey(vectors.wrap.wrapped, bound, privateKey).equals(key))
  assert.throws(() =>
    unwrapEntryKey(vectors.wrap.wrapped, { ...bound, id: vectors.id.toUpperCase() }, privateKey),
  )
})
