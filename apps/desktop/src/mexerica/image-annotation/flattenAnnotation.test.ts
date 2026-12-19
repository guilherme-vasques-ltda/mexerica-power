// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  annotatedFileName,
  AnnotationSizeLimitError,
  encodeWithinLimit,
  flattenAnnotatedImage,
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

test('flattenAnnotatedImage renders on original 4K bitmap and scales marks from preview viewSize', async () => {
  const calls: { op: string; args: unknown[] }[] = []
  let closed = false
  let createdCanvas: { width: number; height: number } | undefined

  const prevCreateBitmap = globalThis.createImageBitmap
  const prevDocument = globalThis.document
  const prevPath2D = globalThis.Path2D

  try {
    globalThis.createImageBitmap = (async () => ({
      width: 3840,
      height: 2160,
      close: () => {
        closed = true
      },
    })) as unknown as typeof createImageBitmap
    globalThis.Path2D = class MockPath2D {
      readonly d: string
      constructor(d?: string) {
        this.d = d ?? ''
      }
    } as unknown as typeof Path2D
    globalThis.document = {
      createElement: () => {
        const canvas = {
          width: 0,
          height: 0,
          getContext: () => ({
            save: () => calls.push({ op: 'save', args: [] }),
            restore: () => calls.push({ op: 'restore', args: [] }),
            scale: (sx: number, sy: number) => calls.push({ op: 'scale', args: [sx, sy] }),
            drawImage: (_img: unknown, x: number, y: number, w: number, h: number) =>
              calls.push({ op: 'drawImage', args: [x, y, w, h] }),
            stroke: () => calls.push({ op: 'stroke', args: [] }),
            lineCap: '',
            lineJoin: '',
            strokeStyle: '',
            lineWidth: 0,
          }),
          toBlob: (cb: (blob: Blob | null) => void, type: string) =>
            cb(new Blob([new Uint8Array(64)], { type })),
        }

        createdCanvas = canvas

        return canvas
      },
    } as unknown as Document

    const file = await flattenAnnotatedImage({
      source: new Blob([new Uint8Array(16)], { type: 'image/png' }),
      fileName: 'photo-4k.png',
      mimeType: 'image/png',
      naturalSize: { width: 1568, height: 882 },
      marks: [
        {
          id: 1,
          kind: 'draw',
          color: 'rgb(245, 138, 31)',
          width: 4,
          path: 'M 10 20 L 100 200',
          points: [
            { x: 10, y: 20 },
            { x: 100, y: 200 },
          ],
          bounds: { x: 0, y: 0, width: 110, height: 210 },
        },
      ],
    })

    assert.equal(file.type, 'image/png')
    assert.equal(createdCanvas?.width, 3840)
    assert.equal(createdCanvas?.height, 2160)
    assert.equal(closed, true)
    assert.deepEqual(calls.find((c) => c.op === 'drawImage')?.args, [0, 0, 3840, 2160])
    const scaleCall = calls.find((c) => c.op === 'scale')?.args as [number, number]

    assert.ok(scaleCall)
    assert.ok(Math.abs(scaleCall[0] - 3840 / 1568) < 0.001)
    assert.ok(Math.abs(scaleCall[1] - 2160 / 882) < 0.001)
  } finally {
    globalThis.createImageBitmap = prevCreateBitmap
    globalThis.document = prevDocument
    globalThis.Path2D = prevPath2D
  }
})
