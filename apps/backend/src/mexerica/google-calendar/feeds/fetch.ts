// Downloads a calendar shared by link, with the protections approved for links people paste:
// https only (webcal is read as https), no sign-in in the link, the default port, every address
// the host resolves to on the public internet and the connection pinned to a checked address,
// each redirect checked again before it is followed (three at most), 10 seconds and 2 MB at most.
import dns from 'node:dns/promises'
import net from 'node:net'

import { AppError } from '@/lib/errors'
import { isBlockedAddress, pinnedRequest } from '@/lib/net/safe-outbound'

import { looksLikeCalendar } from './ics'

import type { HostLookup, PinnedRequestInput } from '@/lib/net/safe-outbound'

export const FEED_MAX_BYTES = 2 * 1024 * 1024
const MAX_REDIRECTS = 3
const TIMEOUT_MS = 10_000

const failure = (code: string, message: string, status: 400 | 502 = 400) =>
  new AppError(status, code, message)

const invalid = () =>
  failure('feed_url_invalid', 'Paste the calendar’s https:// or webcal:// link, without a sign-in')
const notPublic = () =>
  failure('feed_private_address', 'This link points to a private or local network address')
const unreachable = () => failure('feed_unreachable', 'This calendar link did not answer', 502)

const bare = (hostname: string) =>
  hostname
    .replace(/^\[|\]$/gu, '')
    .replace(/\.$/u, '')
    .toLowerCase()

/** The link as a URL this server may dial, or a refusal. webcal:// is read as https://. */
export function feedUrl(raw: string): URL {
  const trimmed = raw.trim()

  if (trimmed.length > 2048) throw invalid()
  const url = URL.parse(trimmed.replace(/^webcals?:\/\//iu, 'https://'))

  if (!url || url.protocol !== 'https:' || url.username || url.password || url.port !== '') {
    throw invalid()
  }
  const host = bare(url.hostname)

  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) {
    throw notPublic()
  }
  if (
    host.endsWith('.internal') ||
    host.endsWith('.svc') ||
    (!host.includes('.') && !net.isIP(host))
  ) {
    throw notPublic()
  }
  if (net.isIP(host) && isBlockedAddress(host)) throw notPublic()
  url.hash = ''

  return url
}

/** What the app shows of a link: its host and a short fingerprint, never the path or its token. */
export function urlHint(url: URL, fingerprint: string): string {
  return `${bare(url.hostname)}/…${fingerprint.slice(0, 4)}`
}

export type FeedFetchDeps = {
  lookup?: HostLookup
  request?: (input: PinnedRequestInput) => Promise<Response>
}

async function target(url: URL, lookup: HostLookup) {
  const host = bare(url.hostname)

  if (net.isIP(host)) return { hostname: host, address: host, family: net.isIP(host) }
  let addresses: Awaited<ReturnType<HostLookup>>

  try {
    addresses = await lookup(host, { all: true, verbatim: true })
  } catch {
    throw unreachable()
  }
  if (addresses.length === 0) throw unreachable()
  if (addresses.some((entry) => isBlockedAddress(entry.address))) throw notPublic()
  const pick = addresses.find((entry) => entry.family === 4) ?? addresses[0]!

  return { hostname: host, address: pick.address, family: pick.family }
}

async function readCapped(response: Response): Promise<string> {
  const declared = Number(response.headers.get('content-length'))

  if (Number.isFinite(declared) && declared > FEED_MAX_BYTES) {
    await response.body?.cancel().catch(() => undefined)
    throw failure('feed_too_large', 'This calendar is larger than 2 MB')
  }
  const reader = response.body?.getReader() as ReadableStreamDefaultReader<Uint8Array> | undefined

  if (!reader) return ''
  const parts: Uint8Array[] = []
  let size = 0

  for (;;) {
    const { done, value } = await reader.read()

    if (done) break
    size += value.byteLength
    if (size > FEED_MAX_BYTES) {
      await reader.cancel().catch(() => undefined)
      throw failure('feed_too_large', 'This calendar is larger than 2 MB')
    }
    parts.push(value)
  }

  return new TextDecoder().decode(Buffer.concat(parts))
}

/** The calendar's text behind the link, or a refusal with a code the app can explain. */
export async function fetchFeed(raw: string, deps: FeedFetchDeps = {}): Promise<string> {
  const lookup = deps.lookup ?? ((host, options) => dns.lookup(host, options))
  const request = deps.request ?? pinnedRequest
  const signal = AbortSignal.timeout(TIMEOUT_MS)
  let url = feedUrl(raw)

  for (let hop = 0; ; hop++) {
    let response: Response

    try {
      response = await request({
        url,
        method: 'GET',
        headers: new Headers({
          accept: 'text/calendar, text/plain;q=0.5, */*;q=0.1',
          'accept-encoding': 'identity',
          'user-agent': 'Mexerica-Calendar/1',
        }),
        signal,
        target: await target(url, lookup),
      })
    } catch (error) {
      if (error instanceof AppError) throw error
      throw unreachable()
    }
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel().catch(() => undefined)
      const location = response.headers.get('location')

      if (!location || hop >= MAX_REDIRECTS) throw unreachable()
      url = feedUrl(new URL(location, url).toString())
      continue
    }
    if (response.status < 200 || response.status >= 300) {
      await response.body?.cancel().catch(() => undefined)
      throw unreachable()
    }
    let text: string

    try {
      text = await readCapped(response)
    } catch (error) {
      if (error instanceof AppError) throw error
      throw unreachable()
    }
    if (!looksLikeCalendar(text)) {
      throw failure('feed_not_calendar', 'This link does not lead to a calendar (iCal/ICS)')
    }

    return text
  }
}
