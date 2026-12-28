import { createHash } from 'node:crypto'
import { setTimeout } from 'node:timers/promises'

import { MAX_ANNOUNCEMENT_BYTES } from '../../electron/mexerica/desktop-feed-announcement.ts'
import { DESKTOP_DOWNLOAD_ORIGIN } from '../../electron/mexerica/desktop-update-channel.ts'

import { signedRequest } from './download-s3-request.mjs'

export const DESKTOP_FEED_BUCKET = 'mexerica-desktop-releases'
const WAIT = 300_000
const IMMUTABLE = 'public, max-age=31536000, immutable'
const UNCACHED = 'no-store'
const RETRYABLE = new Set([408, 429, 500, 502, 503, 504])

function requireThat(ok, message) {
  if (!ok) throw new Error(message)
}

async function responseHash(response, limit) {
  let size = 0
  const hash = createHash('sha256')

  for await (const chunk of response.body) {
    size += chunk.length
    requireThat(size <= limit, 'Download exceeds the approved size')
    hash.update(chunk)
  }

  return { size, sha256: hash.digest('hex') }
}

export function desktopFeedStore(env, send = fetch) {
  const request = async (url, options) => {
    const read = options.method !== 'PUT'

    for (let attempt = 0; ; attempt++) {
      try {
        const result = await send(url, {
          ...options,
          redirect: 'error',
          signal: AbortSignal.timeout(WAIT),
        })

        if (!read || attempt === 2 || !RETRYABLE.has(result.status)) return result
        await result.body?.cancel()
      } catch (error) {
        if (!read || attempt === 2) throw error
      }
      await setTimeout(250 * (attempt + 1))
    }
  }
  const origin = (method, key, headers = {}, bytes) => {
    const { url, init } = signedRequest({
      env,
      bucket: DESKTOP_FEED_BUCKET,
      method,
      key,
      headers: { 'accept-encoding': 'identity', ...headers },
      bytes,
    })

    return request(url, init)
  }
  const edge = (key, headers) =>
    request(`${DESKTOP_DOWNLOAD_ORIGIN}/${key}`, {
      headers: { 'cache-control': 'no-cache', 'accept-encoding': 'identity', ...headers },
    })

  const read = async (key, answer, allowMissing) => {
    const response = await answer

    if (response.status === 404 && allowMissing) return null
    requireThat(response.status === 200, `Cannot read ${key}: HTTP ${response.status}`)
    const chunks = []
    let length = 0

    for await (const chunk of response.body) {
      length += chunk.length
      requireThat(length <= MAX_ANNOUNCEMENT_BYTES, `Announcement exceeds the limit: ${key}`)
      chunks.push(chunk)
    }

    return { bytes: Buffer.concat(chunks), etag: response.headers.get('etag') }
  }

  return {
    read: (key) => read(key, origin('GET', key), true),
    readEdge: async (key) => (await read(key, edge(key), false)).bytes,
    async put(key, bytes, expected, immutable = false) {
      const response = await origin(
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
      requireThat(response.status === 200, `Cannot write ${key}: HTTP ${response.status}`)

      return true
    },
    async verifyFile(key, approved, firstByte) {
      for (const result of [() => origin('GET', key), () => edge(key)]) {
        const response = await result()

        requireThat(response.status === 200, `Cannot verify ${key}: HTTP ${response.status}`)
        const file = await responseHash(response, approved.size)

        requireThat(
          file.size === approved.size && file.sha256 === approved.sha256,
          `Remote file differs from the approved receipt: ${key}`,
        )
      }
      const range = await edge(key, { range: 'bytes=0-0' })

      requireThat(
        range.status === 206 && range.headers.get('content-range') === `bytes 0-0/${approved.size}`,
        `Invalid range response: ${key}`,
      )
      const bytes = await range.arrayBuffer()

      requireThat(
        bytes.byteLength === 1 && new Uint8Array(bytes)[0] === firstByte,
        `Range byte differs: ${key}`,
      )
    },
  }
}
