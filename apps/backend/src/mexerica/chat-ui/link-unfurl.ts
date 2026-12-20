import dns from 'node:dns/promises'
import net from 'node:net'

import { isBlockedAddress, pinnedRequest, privateHostReason } from '@/lib/net/safe-outbound'

import { ttlCache } from '../skills-discover/cache'

import { parseLinkMeta } from './link-meta'

import type { HostLookup, PinnedRequestInput, ResolvedTarget } from '@/lib/net/safe-outbound'

/**
 * The link preview of MEP-1100: this server opens the page a Bot cites, never the person's device.
 * Every hop is resolved, classified and pinned by safe-outbound, always as if private hosts were
 * refused (a self-hosted server's own allowance does not reach links a Bot writes). Only https on
 * port 443, at most 3 redirects, 5 s per fetch, no cookies, the page read up to 1 MB and the image
 * up to 512 KB of PNG, JPEG, GIF or WebP, returned inline so the app never contacts the site.
 */
export type LinkPreview = {
  url: string
  title?: string
  description?: string
  siteName?: string
  /** `data:image/...;base64,...`, checked by type and by its first bytes. */
  image?: string
}

export const LINK_FETCH = Object.freeze({
  maxRedirects: 3,
  timeoutMs: 5_000,
  maxPageBytes: 1024 * 1024,
  maxImageBytes: 512 * 1024,
  userAgent: 'MexericaLinkPreview/1 (+https://mexerica.app)',
})

export type LinkFetchDeps = {
  lookup?: HostLookup
  request?: (input: PinnedRequestInput) => Promise<Response>
}

class LinkRefused extends Error {}

const systemLookup: HostLookup = async (hostname, options) => await dns.lookup(hostname, options)

/** The address to pin `url` to, or a refusal: https, port 443, no credentials, public only. */
export async function linkTarget(
  url: URL,
  lookup: HostLookup = systemLookup,
): Promise<ResolvedTarget> {
  if (url.protocol !== 'https:') throw new LinkRefused('only https links are previewed')
  if (url.port && url.port !== '443') throw new LinkRefused('only the default https port')
  if (url.username || url.password) throw new LinkRefused('links with credentials are refused')
  const reason = privateHostReason(url)

  if (reason) throw new LinkRefused(reason)
  let host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase()

  while (host.endsWith('.')) host = host.slice(0, -1)
  const literal = net.isIP(host)

  if (literal) return { hostname: host, address: host, family: literal }
  const addresses = await lookup(host, { all: true, verbatim: true }).catch(() => [])

  if (addresses.length === 0) throw new LinkRefused('the host does not resolve')
  if (addresses.some((entry) => isBlockedAddress(entry.address))) {
    throw new LinkRefused('the host resolves to a private address')
  }
  const target = addresses.find((entry) => entry.family === 4) ?? addresses[0]!

  return { hostname: host, address: target.address, family: target.family }
}

/** GET with every redirect checked again before it is followed. */
export async function guardedGet(
  raw: string,
  accept: string,
  deps: LinkFetchDeps,
  signal: AbortSignal,
  userAgent: string = LINK_FETCH.userAgent,
) {
  const request = deps.request ?? pinnedRequest
  let url = new URL(raw)

  for (let hop = 0; ; hop += 1) {
    const target = await linkTarget(url, deps.lookup)
    const headers = new Headers({
      accept,
      'accept-encoding': 'identity',
      'user-agent': userAgent,
    })
    const response = await request({ url, method: 'GET', headers, signal, target })
    const location = response.headers.get('location')

    if (response.status < 300 || response.status >= 400 || !location) return response
    await response.body?.cancel()
    if (hop >= LINK_FETCH.maxRedirects) throw new LinkRefused('too many redirects')
    url = new URL(location, url)
  }
}

/** The body up to `limit` bytes; the rest is never downloaded. */
export async function readUpTo(
  response: Response,
  limit: number,
): Promise<{ bytes: Uint8Array; whole: boolean }> {
  const reader = response.body?.getReader()

  if (!reader) return { bytes: new Uint8Array(), whole: true }
  const chunks: Uint8Array[] = []
  let size = 0

  for (;;) {
    const { done, value } = (await reader.read()) as { done: boolean; value?: Uint8Array }

    if (done || !value) return { bytes: Buffer.concat(chunks), whole: true }
    chunks.push(value.subarray(0, limit - size))
    size += value.byteLength
    if (size >= limit) {
      await reader.cancel()

      return { bytes: Buffer.concat(chunks), whole: false }
    }
  }
}

export const mediaType = (response: Response) =>
  (response.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase()

function decodePage(bytes: Uint8Array, contentType: string | null): string {
  const charset = /charset=["']?([\w-]+)/i.exec(contentType ?? '')?.[1]

  try {
    return new TextDecoder(
      (charset ?? 'utf-8') as ConstructorParameters<typeof TextDecoder>[0],
    ).decode(bytes)
  } catch {
    return new TextDecoder('utf-8').decode(bytes)
  }
}

export const IMAGE_SIGNATURES: Record<string, (b: Uint8Array) => boolean> = {
  'image/png': (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/gif': (b) => b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38,
  'image/webp': (b) =>
    String.fromCharCode(...b.subarray(0, 4)) === 'RIFF' &&
    String.fromCharCode(...b.subarray(8, 12)) === 'WEBP',
}

async function fetchImage(raw: string, deps: LinkFetchDeps): Promise<string | undefined> {
  const signal = AbortSignal.timeout(LINK_FETCH.timeoutMs)
  const response = await guardedGet(raw, 'image/png,image/jpeg,image/gif,image/webp', deps, signal)
  const type = mediaType(response)
  const declared = Number(response.headers.get('content-length') ?? '0')

  if (!response.ok || !IMAGE_SIGNATURES[type] || declared > LINK_FETCH.maxImageBytes) {
    await response.body?.cancel()

    return undefined
  }
  const { bytes, whole } = await readUpTo(response, LINK_FETCH.maxImageBytes + 1)

  if (!whole || bytes.byteLength > LINK_FETCH.maxImageBytes || !IMAGE_SIGNATURES[type](bytes))
    return undefined

  return `data:${type};base64,${Buffer.from(bytes).toString('base64')}`
}

/** The preview of `raw`, or null when the page is refused, unreachable or not HTML. */
export async function fetchLinkPreview(
  raw: string,
  deps: LinkFetchDeps = {},
): Promise<LinkPreview | null> {
  try {
    const signal = AbortSignal.timeout(LINK_FETCH.timeoutMs)
    const response = await guardedGet(raw, 'text/html,application/xhtml+xml', deps, signal)
    const type = mediaType(response)

    if (!response.ok || (type !== 'text/html' && type !== 'application/xhtml+xml')) {
      await response.body?.cancel()

      return null
    }
    const { bytes } = await readUpTo(response, LINK_FETCH.maxPageBytes)
    const meta = parseLinkMeta(decodePage(bytes, response.headers.get('content-type')), raw)
    const image = meta.image ? await fetchImage(meta.image, deps).catch(() => null) : null

    return {
      url: raw,
      ...(meta.title ? { title: meta.title } : {}),
      ...(meta.description ? { description: meta.description } : {}),
      ...(meta.siteName ? { siteName: meta.siteName } : {}),
      ...(image ? { image } : {}),
    }
  } catch {
    return null
  }
}

const previews = ttlCache<LinkPreview>(6 * 60 * 60 * 1000, 500)
const failures = ttlCache<true>(30 * 60 * 1000, 500)
const pending = new Map<string, Promise<LinkPreview | null>>()
const MAX_PENDING = 20

/** `fetchLinkPreview`, kept for six hours per link (a failure for 30 minutes), one fetch at a time
 * per link and at most 20 at once. */
export async function linkPreview(
  raw: string,
  deps: LinkFetchDeps = {},
): Promise<LinkPreview | null> {
  const cached = previews.get(raw)

  if (cached) return cached
  if (failures.get(raw)) return null
  const running = pending.get(raw)

  if (running) return await running
  if (pending.size >= MAX_PENDING) return null
  const fetching = fetchLinkPreview(raw, deps)
    .then((preview) => {
      if (preview) previews.set(raw, preview)
      else failures.set(raw, true)

      return preview
    })
    .finally(() => pending.delete(raw))

  pending.set(raw, fetching)

  return await fetching
}

/** For tests. */
export function clearLinkPreviews() {
  previews.clear()
  failures.clear()
}
