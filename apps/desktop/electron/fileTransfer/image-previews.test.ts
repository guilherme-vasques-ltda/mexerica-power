import assert from 'node:assert/strict'
import { test } from 'node:test'

import sharp from 'sharp'

import { createTransferImagePreviews } from './image-previews.ts'

import type { TransferGroup } from './types'

const png = await sharp({
  create: { width: 1000, height: 750, channels: 3, background: '#ef9864' },
})
  .png()
  .toBuffer()
const group = (expiresAt = new Date(Date.now() + 60_000).toISOString()): TransferGroup => ({
  groupId: 'one',
  direction: 'download',
  status: 'ready',
  label: null,
  expiresAt,
  files: [
    {
      id: 'picture',
      fileName: 'sample.png',
      relPath: 'sample.png',
      contentType: 'image/png',
      size: png.length,
      status: 'ready',
      downloadUrl: 'https://storage.test/one/image?short-lived',
    },
  ],
})
const fileResponse = (bytes: Buffer, tag = 'photo-a') =>
  new Response(new Uint8Array(bytes), { headers: { ETag: tag } })

test('a signed group gets a smaller preview that preserves the original and is reused on reopening', async () => {
  const urls: unknown[] = []
  let removed = false
  let version = 'photo-a'
  const preview = createTransferImagePreviews((async (url, init) => {
    if (new Headers(init?.headers).has('range')) {
      return new Response(null, { status: removed ? 404 : 206, headers: { ETag: version } })
    }
    urls.push(url)

    return fileResponse(png, version)
  }) as typeof fetch)
  const first = await preview(group())
  const original = group().files[0]!

  assert.equal(first.files[0]?.downloadUrl, original.downloadUrl)
  const src = first.files[0]?.imagePreview ?? ''

  assert.match(src, /^data:image\/webp;base64,/u)
  assert.ok(src.length < png.length / 2)
  const bytes = Buffer.from(src.split(',')[1]!, 'base64')
  const metadata = await sharp(bytes).metadata()

  assert.equal(metadata.width, 640)
  assert.equal(metadata.height, 480)
  const repeat = group()

  repeat.files[0]!.downloadUrl = 'https://storage.test/one/image?fresh-signature'
  assert.equal((await preview(repeat)).files[0]?.imagePreview, src)
  assert.deepEqual(urls, [original.downloadUrl])

  version = 'photo-b'
  assert.equal((await preview(repeat)).files[0]?.imagePreview, src)
  assert.equal(urls.length, 2)

  removed = true
  assert.equal((await preview(repeat)).files[0]?.imagePreview, undefined)
  const expired = await preview(group(new Date(0).toISOString()))

  assert.equal(expired.files[0]?.imagePreview, undefined)
  assert.equal(urls.length, 2)
})

test('a quoted image asks only for the first original in its transfer group', async () => {
  const fixture = group()
  const file = fixture.files[0]!
  const urls: unknown[] = []

  fixture.files.push({ ...file, id: 'next', downloadUrl: 'https://storage.test/one/next' })
  const preview = createTransferImagePreviews((async (url) => {
    urls.push(url)

    return fileResponse(png)
  }) as typeof fetch)

  const result = await preview(fixture, 'first')

  assert.match(result.files[0]?.imagePreview ?? '', /^data:image\/webp;base64,/u)
  assert.equal(result.files[1]?.imagePreview, undefined)
  assert.deepEqual(urls, [file.downloadUrl])
})

test('unavailable or unsupported images are kept as-is without a preview fetch', async () => {
  const original = group()
  const file = original.files[0]!
  let calls = 0
  const preview = createTransferImagePreviews((async () => {
    calls++

    return fileResponse(png)
  }) as typeof fetch)

  for (const change of [
    { status: 'expired' },
    { downloadUrl: undefined },
    { contentType: 'image/gif' },
    { contentType: 'image/svg+xml' },
    { size: 10 * 1024 * 1024 },
  ]) {
    const fixture = { ...original, files: [{ ...file, ...change }] }

    assert.deepEqual(await preview(fixture), fixture)
  }
  assert.equal(calls, 0)
})

test('oversized or broken response bytes leave the original link', async () => {
  const tall = await sharp({
    create: { width: 800, height: 22_000, channels: 3, background: '#ffffff' },
  })
    .png()
    .toBuffer()

  for (const bytes of [tall, Buffer.alloc(8 * 1024 * 1024 + 1), Buffer.from('broken')]) {
    const preview = createTransferImagePreviews((async () => fileResponse(bytes)) as typeof fetch)
    const fixture = group()

    assert.deepEqual(await preview(fixture), fixture)
  }
})
