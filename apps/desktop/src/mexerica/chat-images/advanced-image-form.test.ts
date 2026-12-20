import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  appendImageReferences,
  imageSizesForAspect,
  moveImageReference,
} from './advanced-image-form.ts'

import type {
  ChatImageReference,
  ChatImageSize,
} from '../../../shared/mexerica/chat-image-advanced.ts'

const references = Array.from({ length: 16 }, (_, i): ChatImageReference => ({
  kind: i % 2 ? 'gallery' : 'file',
  id: String(i),
}))

test('preserves mixed reference order and rejects the entire addition over the model or app limit', () => {
  assert.deepEqual(appendImageReferences([], references, 16), references)
  assert.equal(appendImageReferences(references, [{ kind: 'file', id: 'extra' }], 20), undefined)
  assert.equal(appendImageReferences([], references, 2), undefined)
  assert.equal(appendImageReferences([], references, 0), undefined)
  assert.equal(appendImageReferences(references, [references[0]], 16)?.length, 16)
})

test('same ID in different sources is not a duplicate, but re-adding the same reference is', () => {
  const file = { kind: 'file', id: 'a' } as const
  const gallery = { kind: 'gallery', id: 'a' } as const

  assert.deepEqual(appendImageReferences([file], [gallery, file, gallery], 2), [file, gallery])
})

test('reorders by one position without editing the source list or wrapping', () => {
  assert.deepEqual(moveImageReference(references, 0, 1), [
    references[1],
    references[0],
    ...references.slice(2),
  ])
  assert.equal(moveImageReference(references, 0, -1), references)
  assert.equal(moveImageReference(references, 15, 1), references)
  assert.equal(references[0].id, '0')
})

test('lists only sizes matching the chosen aspect ratio without assuming a 4K option', () => {
  const sizes: ChatImageSize[] = [
    { aspectRatio: '1:1', resolution: '1K', width: 1024, height: 1024 },
    { aspectRatio: '16:9', resolution: '4K', width: 3840, height: 2160 },
  ]

  assert.deepEqual(imageSizesForAspect(sizes, '1:1'), [sizes[0]])
  assert.deepEqual(imageSizesForAspect(sizes, '9:16'), [])
  assert.deepEqual(imageSizesForAspect(sizes, undefined), [])
})
