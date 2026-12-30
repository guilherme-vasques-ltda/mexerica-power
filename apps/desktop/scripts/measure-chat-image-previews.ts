import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import sharp from 'sharp'

import { createTransferImagePreviews } from '../electron/fileTransfer/image-previews.ts'

import type { TransferGroup } from '../electron/fileTransfer/types'

const docs = fileURLToPath(new URL('../../../docs/', import.meta.url))
const entries = (await readdir(docs, { recursive: true, withFileTypes: true }))
  .filter((entry) => entry.isFile() && /\.png$/iu.test(entry.name))
  .map((entry) => join(entry.parentPath, entry.name))
  .sort(
    (a, b) =>
      Number(b.includes('/evidence/')) - Number(a.includes('/evidence/')) || a.localeCompare(b),
  )
const group: TransferGroup = {
  groupId: 'benchmark',
  direction: 'download',
  status: 'ready',
  label: null,
  expiresAt: new Date(Date.now() + 60_000).toISOString(),
  files: [],
}
const originals = new Map<string, { bytes: Buffer; rgba: number }>()

for (const path of entries) {
  const bytes = await readFile(path)
  const { width, height } = await sharp(bytes).metadata()

  if (width * height > 16_000_000 || Math.max(width, height) <= 640 || bytes.length > 8_388_608)
    continue
  const id = String(group.files.length)
  const url = `https://fixture.test/${id}`

  originals.set(url, { bytes, rgba: width * height * 4 })
  group.files.push({
    id,
    fileName: `sample-${id}.png`,
    relPath: `sample-${id}.png`,
    downloadUrl: url,
    size: bytes.length,
    contentType: 'image/png',
    status: 'ready',
  })
  if (group.files.length === 20) break
}
if (group.files.length < 20) throw new Error('20 eligible files are required for the measurement')

let fullReads = 0
let rangeReads = 0
let fetchedBytes = 0
const previews = createTransferImagePreviews((async (source, init) => {
  const url = source instanceof Request ? source.url : source
  const original = originals.get(url instanceof URL ? url.href : url)!

  if (new Headers(init?.headers).has('range')) {
    rangeReads++
    fetchedBytes++

    return new Response(new Uint8Array(original.bytes.subarray(0, 1)), {
      status: 206,
      headers: { ETag: 'fixture' },
    })
  }
  fullReads++
  fetchedBytes += original.bytes.length

  return new Response(new Uint8Array(original.bytes), { headers: { ETag: 'fixture' } })
}) as typeof fetch)
const total = [...originals.values()].reduce((n, file) => n + file.bytes.length, 0)
const rgba = [...originals.values()].reduce((n, file) => n + file.rgba, 0)

for (const mode of ['cold', 'reopened']) {
  fetchedBytes = 0
  fullReads = 0
  rangeReads = 0
  const start = performance.now()
  const result = await previews(group)
  const durationMs = Math.round(performance.now() - start)
  let displayedRgbaBytes = 0
  let rendererImageBytes = 0
  let rendererOriginalBytes = 0
  let thumbnails = 0

  for (const file of result.files) {
    if (file.imagePreview) {
      const decoded = Buffer.from(file.imagePreview.split(',')[1]!, 'base64')
      const { width, height } = await sharp(decoded).metadata()

      thumbnails++
      displayedRgbaBytes += width * height * 4
      rendererImageBytes += file.imagePreview.length
    } else {
      const fallback = originals.get(file.downloadUrl!)!

      displayedRgbaBytes += fallback.rgba
      rendererImageBytes += fallback.bytes.length
      rendererOriginalBytes += fallback.bytes.length
    }
  }
  console.log(
    JSON.stringify({
      mode,
      thumbnails,
      durationMs,
      originalBytes: total,
      originalRgbaBytes: rgba,
      fullReads,
      rangeReads,
      fetchedBytes,
      displayedRgbaBytes,
      rendererImageBytes,
      totalTransferBytes: fetchedBytes + rendererOriginalBytes,
    }),
  )
}
