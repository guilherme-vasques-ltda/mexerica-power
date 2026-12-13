import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { openPart, sealPart } from './seal.ts'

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
