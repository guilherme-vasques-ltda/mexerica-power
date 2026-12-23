import { createHash } from 'node:crypto'

import { isDarkLogo } from './composio-logo-tone'

import type { StoredLogo } from './composio-catalog-store'

/** Only the provider's own logo host is read, over https, and each logo is small and an image. */
const LOGO_HOSTS = new Set(['logos.composio.dev'])
const MAX_LOGO_BYTES = 256 * 1024
const LOGO_TIMEOUT_MS = 10_000
const IMAGE_TYPES = new Set([
  'image/svg+xml',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/x-icon',
  'image/vnd.microsoft.icon',
])

/** The logo address the server reads and keeps, or null for one from anywhere else. */
export function logoSource(raw: string): string | null {
  const url = URL.parse(raw)

  return url?.protocol === 'https:' &&
    !url.username &&
    !url.password &&
    url.port === '' &&
    LOGO_HOSTS.has(url.hostname)
    ? url.href
    : null
}

async function readCapped(body: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0

  for (;;) {
    const { done, value } = await reader.read()

    if (done) break
    size += value.byteLength
    if (size > MAX_LOGO_BYTES) {
      await reader.cancel()
      throw new Error('The logo is too large')
    }
    chunks.push(value)
  }

  return Buffer.concat(chunks)
}

/** Reads one logo from the provider's logo host, refusing redirects, other types and big files. */
export async function fetchProviderLogo(raw: string, read = fetch): Promise<StoredLogo> {
  const url = logoSource(raw)

  if (!url) throw new Error('The logo is not on the provider logo host')
  const res = await read(url, {
    redirect: 'error',
    headers: { accept: 'image/*' },
    signal: AbortSignal.timeout(LOGO_TIMEOUT_MS),
  })

  if (!res.ok || !res.body) throw new Error(`The logo answered HTTP ${String(res.status)}`)
  const contentType = (res.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase()

  if (!contentType || !IMAGE_TYPES.has(contentType)) {
    await res.body.cancel()
    throw new Error('The logo is not an image')
  }
  if (Number(res.headers.get('content-length') ?? 0) > MAX_LOGO_BYTES) {
    await res.body.cancel()
    throw new Error('The logo is too large')
  }
  const data = await readCapped(res.body)

  if (data.byteLength === 0) throw new Error('The logo is empty')

  return {
    url,
    contentType,
    data,
    version: createHash('sha256').update(data).digest('hex').slice(0, 16),
    dark: isDarkLogo(contentType, data),
  }
}

/** A kept logo as served: cached for good (its address carries the version), never run as a page. */
export function keptLogoResponse(logo: StoredLogo) {
  return new Response(new Uint8Array(logo.data), {
    headers: {
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Content-Type': logo.contentType,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      'Cross-Origin-Resource-Policy': 'cross-origin',
    },
  })
}
