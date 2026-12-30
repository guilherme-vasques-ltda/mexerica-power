import { readCappedBytes } from './read-capped.ts'

import type { ResolvedFile, TransferGroup } from './types'

const INPUT_MAX = 8 * 1024 * 1024
const PIXEL_MAX = 16_000_000
const OUTPUT_MAX = 64 * 1024
const CACHE_ENTRIES = 40
const CACHE_AGE = 120_000
const MAX_ACTIVE = 2
const BATCH_WAIT = 1_500
const FORMATS = new Set(['jpeg', 'png', 'webp'])
const MIME = new Set(['image/jpeg', 'image/png', 'image/webp'])

async function encode(file: ResolvedFile, signal: AbortSignal, read: typeof fetch) {
  const response = await read(file.downloadUrl!, { signal, redirect: 'error' })

  if (!response.ok || !response.body) return
  const bytes = await readCappedBytes(response.body, INPUT_MAX)

  if (!bytes || signal.aborted) return
  const { default: sharp } = await import('sharp')
  const image = sharp(bytes, { limitInputPixels: PIXEL_MAX }).timeout({ seconds: 1 })
  const info = await image.metadata()

  if (!FORMATS.has(info.format) || (info.pages ?? 1) > 1 || !info.width || !info.height) return
  if (info.width * info.height > PIXEL_MAX || Math.max(info.width, info.height) <= 640) return
  // PNG animation uses this chunk, which the decoder may report as a still.
  if (
    info.format === 'png' &&
    Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).includes('acTL')
  )
    return
  const preview = await image
    .autoOrient()
    .resize(640, 640, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 82, effort: 0 })
    .toBuffer()

  // Include base64 overhead in the comparison with the original.
  if (preview.length > OUTPUT_MAX || preview.length * 2 >= bytes.length) return

  return {
    src: `data:image/webp;base64,${preview.toString('base64')}`,
    version: response.headers.get('etag'),
  }
}

/**
 * In-memory previews for groups freshly resolved with the viewer's credentials. Only the
 * signed URL returned by that read is fetched. Never accept a URL or a preview from the renderer.
 */
export function createTransferImagePreviews(read: typeof fetch = fetch) {
  const cache = new Map<string, { src: string; until: number; version: string }>()
  let active = 0

  async function preview(groupId: string, file: ResolvedFile, until: number, signal: AbortSignal) {
    if (
      file.status !== 'ready' ||
      !file.downloadUrl ||
      !MIME.has(file.contentType?.toLowerCase() ?? '') ||
      !file.size ||
      file.size > INPUT_MAX
    )
      return

    const url = new URL(file.downloadUrl)

    if (url.protocol !== 'https:' && url.protocol !== 'http:') return
    const key = JSON.stringify([groupId, file.id, file.size, url.origin, url.pathname])
    const held = cache.get(key)

    if (signal.aborted || active >= MAX_ACTIVE) return
    active++
    try {
      if (held) {
        cache.delete(key)
        if (held.until > Date.now()) {
          // The record can still resolve after the original has been removed. Check that the
          // newly signed link can still read it before presenting a cached copy.
          const check = await read(url, {
            signal,
            redirect: 'error',
            headers: { Range: 'bytes=0-0' },
          })

          await check.body?.cancel().catch(() => {})
          if (!check.ok || signal.aborted || Date.now() >= until) return
          if (check.headers.get('etag') === held.version) {
            cache.set(key, held)

            return held.src
          }
        }
      }
      const image = await encode(file, signal, read)

      if (!image || signal.aborted || Date.now() >= until) return
      if (image.version) {
        if (cache.size >= CACHE_ENTRIES) {
          const first = cache.keys().next().value

          if (first !== undefined) cache.delete(first)
        }
        cache.set(key, {
          src: image.src,
          until: Math.min(until, Date.now() + CACHE_AGE),
          version: image.version,
        })
      }

      return image.src
    } finally {
      active--
    }
  }

  return async (
    group: TransferGroup,
    selection: 'first' | 'all' = 'all',
  ): Promise<TransferGroup> => {
    const until = Date.parse(group.expiresAt ?? '')

    if (!Number.isFinite(until) || Date.now() >= until) return group
    const signal = AbortSignal.timeout(BATCH_WAIT)
    const files = group.files.slice()
    const indices =
      selection === 'first'
        ? [files.findIndex((file) => file.status === 'ready' && file.downloadUrl)].filter(
            (i) => i >= 0,
          )
        : files.map((_, i) => i)
    let next = 0
    const worker = async () => {
      while (next < indices.length) {
        const index = indices[next++]!
        const file = files[index]!
        const src = await preview(group.groupId, file, until, signal).catch(() => undefined)

        if (src && Date.now() < until) files[index] = { ...file, imagePreview: src }
      }
    }

    // Stop waiting even if a native resize is still unwinding. The global concurrency
    // slot stays occupied until the operation actually finishes.
    const done = Promise.all([worker(), worker()])

    await new Promise<void>((resolve) => {
      if (signal.aborted) {
        resolve()

        return
      }
      signal.addEventListener('abort', () => resolve(), { once: true })
      void done.then(() => resolve())
    })

    return { ...group, files: files.slice() }
  }
}

export const transferImagePreviews = createTransferImagePreviews()
