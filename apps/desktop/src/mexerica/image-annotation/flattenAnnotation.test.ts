// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  annotatedFileName,
  AnnotationSizeLimitError,
  encodeWithinLimit,
  MAX_UPLOAD_IMAGE_BYTES,
  resolveOutputMimeType,
} from './flattenAnnotation.ts'

test('MAX_UPLOAD_IMAGE_BYTES matches backend 100 MB storage limit', () => {
  assert.equal(MAX_UPLOAD_IMAGE_BYTES, 100 * 1024 * 1024)
})

test('resolveOutputMimeType keeps jpeg/webp and normalizes others to png', () => {
  assert.equal(resolveOutputMimeType('image/jpeg'), 'image/jpeg')
  assert.equal(resolveOutputMimeType('image/webp'), 'image/webp')
  assert.equal(resolveOutputMimeType('image/png'), 'image/png')
  assert.equal(resolveOutputMimeType('image/gif'), 'image/png')
})

test('annotatedFileName updates extension to match encoded mime type', () => {
  assert.equal(annotatedFileName('screenshot.png', 'image/png'), 'screenshot.png')
  assert.equal(annotatedFileName('screenshot.png', 'image/jpeg'), 'screenshot.jpg')
  assert.equal(annotatedFileName('photo.jpeg', 'image/webp'), 'photo.webp')
  assert.equal(annotatedFileName('noext', 'image/png'), 'noext.png')
})

test('encodeWithinLimit falls back to compressed format when preferred exceeds maxBytes', async () => {
  const attempts: string[] = []
  const file = await encodeWithinLimit({
    fileName: 'huge.png',
    preferredMime: 'image/png',
    maxBytes: 100,
    encode: async (attempt) => {
      attempts.push(`${attempt.mimeType}@${attempt.quality}@${attempt.scale}`)
      const size = attempt.mimeType === 'image/png' ? 200 : 80

      return new Blob([new Uint8Array(size)], { type: attempt.mimeType })
    },
  })

  assert.equal(file.type, 'image/webp')
  assert.equal(file.name, 'huge.webp')
  assert.equal(file.size, 80)
  assert.deepEqual(attempts, ['image/png@0.92@1', 'image/webp@0.85@1'])
})

test('encodeWithinLimit throws AnnotationSizeLimitError when every attempt exceeds maxBytes', async () => {
  await assert.rejects(
    () =>
      encodeWithinLimit({
        fileName: 'too-big.png',
        preferredMime: 'image/png',
        maxBytes: 50,
        encode: async (attempt) => new Blob([new Uint8Array(120)], { type: attempt.mimeType }),
      }),
    (error: unknown) => {
      assert.ok(error instanceof AnnotationSizeLimitError)
      assert.equal(error.sizeBytes, 120)
      assert.equal(error.maxBytes, 50)

      return true
    },
  )
})
