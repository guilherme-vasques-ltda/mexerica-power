import { createHash } from 'node:crypto'
import { setTimeout } from 'node:timers/promises'

import { MAX_ANNOUNCEMENT_BYTES } from '../../electron/mexerica/desktop-feed-announcement.ts'
import { DESKTOP_DOWNLOAD_ORIGIN } from '../../electron/mexerica/desktop-update-channel.ts'

import { signedRequest } from './download-s3-request.mjs'

export const DESKTOP_FILES_BUCKET = 'mexerica-desktop-releases'
export const DESKTOP_ANNOUNCEMENT_BUCKET = 'mexerica-desktop-announcements'
const WAIT = 300_000
const IMMUTABLE = 'public, max-age=31536000, immutable'
const UNCACHED = 'no-store'
const RETRYABLE = new Set([408, 429, 500, 502, 503, 504])

function requireThat(ok, message) {
  if (!ok) throw new Error(message)
}

async function retryRead(read) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await read()
    } catch (error) {
      const retry =
        error?.retryable ||
        error instanceof TypeError ||
        ['AbortError', 'TimeoutError'].includes(error?.name)

      if (!retry || attempt === 2) throw error
    }
    await setTimeout(250 * (attempt + 1))
  }
}

async function requireStatus(response, expected, key) {
  if (response.status === expected) return
  await response.body?.cancel()
  const error = new Error(`Cannot read ${key}: HTTP ${response.status}`)

  error.retryable = RETRYABLE.has(response.status)
  throw error
}

async function responseHash(response, limit) {
  let size = 0
  let firstByte
  const hash = createHash('sha256')

  for await (const chunk of response.body) {
    if (size === 0) firstByte = chunk[0]
    size += chunk.length
    requireThat(size <= limit, 'Download exceeds the approved size')
    hash.update(chunk)
  }

  return { size, sha256: hash.digest('hex'), firstByte }
}

async function verifyBytes(key, approved, response) {
  await requireStatus(response, 200, key)
  const file = await responseHash(response, approved.size)

  requireThat(
    file.size === approved.size && file.sha256 === approved.sha256,
    `Remote file differs from the approved receipt: ${key}`,
  )

  return file.firstByte
}

/** A retention rule answers this for a key that exists, even to a write that never replaces. */
const lockedObject = async (response) =>
  (await response.text()).includes('<Code>ObjectLockedByBucketPolicy</Code>')

export function desktopFeedStore({ files, announcements } = {}, send = fetch) {
  const request = (url, options) =>
    send(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(WAIT) })
  const origin =
    (bucket, env) =>
    (method, key, headers = {}, bytes) => {
      const { url, init } = signedRequest({
        env,
        bucket,
        method,
        key,
        headers: { 'accept-encoding': 'identity', ...headers },
        bytes,
      })

      return request(url, init)
    }
  const filesOrigin = origin(DESKTOP_FILES_BUCKET, files ?? {})
  const announcementsOrigin = origin(DESKTOP_ANNOUNCEMENT_BUCKET, announcements ?? {})
  const edge = (key, headers) =>
    request(`${DESKTOP_DOWNLOAD_ORIGIN}/${key}`, {
      headers: { 'cache-control': 'no-cache', 'accept-encoding': 'identity', ...headers },
    })

  const read = (key, answer, allowMissing) =>
    retryRead(async () => {
      const response = await answer()

      if (response.status === 404 && allowMissing) return null
      await requireStatus(response, 200, key)
      const chunks = []
      let length = 0

      for await (const chunk of response.body) {
        length += chunk.length
        requireThat(length <= MAX_ANNOUNCEMENT_BYTES, `Announcement exceeds the limit: ${key}`)
        chunks.push(chunk)
      }

      return { bytes: Buffer.concat(chunks), etag: response.headers.get('etag') }
    })

  const put = async (write, key, bytes, expected, immutable) => {
    const response = await write(
      'PUT',
      key,
      {
        'cache-control': immutable ? IMMUTABLE : UNCACHED,
        'content-type': key.endsWith('.json') ? 'application/json' : 'application/octet-stream',
        ...(expected === null ? { 'if-none-match': '*' } : { 'if-match': expected }),
      },
      bytes,
    )

    if (response.status === 412) return false
    if (expected === null && response.status === 409 && (await lockedObject(response))) return false
    requireThat(response.status === 200, `Cannot write ${key}: HTTP ${response.status}`)

    return true
  }

  return {
    read: (key) => read(key, () => announcementsOrigin('GET', key), true),
    readEdge: async (key) => (await read(key, () => edge(key), false)).bytes,
    put: (key, bytes, expected, immutable = false) =>
      put(announcementsOrigin, key, bytes, expected, immutable),
    stageFile: (key, bytes) => put(filesOrigin, key, bytes, null, true),
    verifyOriginFile: (key, approved) =>
      retryRead(async () => verifyBytes(key, approved, await filesOrigin('GET', key))),
    verifyPublicFile: (key, approved) =>
      retryRead(async () => {
        const firstByte = await verifyBytes(key, approved, await edge(key))
        const range = await edge(key, { range: 'bytes=0-0' })

        await requireStatus(range, 206, key)
        requireThat(
          range.headers.get('content-range') === `bytes 0-0/${approved.size}`,
          `Invalid range response: ${key}`,
        )
        const bytes = await range.arrayBuffer()

        requireThat(
          bytes.byteLength === 1 && new Uint8Array(bytes)[0] === firstByte,
          `Range byte differs: ${key}`,
        )
      }),
  }
}
