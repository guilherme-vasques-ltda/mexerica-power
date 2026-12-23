import { lookup as dnsLookup } from 'node:dns'
import { request } from 'node:https'
import { BlockList, isIP } from 'node:net'

import {
  ICON_FILE_MAX_BYTES,
  ICON_FILE_TYPES,
  iconLinkAllowed,
} from '../../shared/mexerica/mcp-icons.ts'

import type { LookupAddress } from 'node:dns'
import type { IncomingMessage } from 'node:http'

const MAX_REDIRECTS = 3
const TIMEOUT_MS = 10_000

/* eslint-disable sonarjs/no-hardcoded-ip -- the ranges refused as not public; nothing is dialled */
const notPublicV4 = new BlockList()
const notPublicV6 = new BlockList()

for (const [net, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  notPublicV4.addSubnet(net, prefix, 'ipv4')
}
for (const [net, prefix] of [
  ['::', 127],
  ['64:ff9b::', 96],
  ['64:ff9b:1::', 48],
  ['100::', 64],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['fc00::', 7],
  ['fe80::', 10],
  ['fec0::', 10],
  ['ff00::', 8],
] as const) {
  notPublicV6.addSubnet(net, prefix, 'ipv6')
}

/* eslint-enable sonarjs/no-hardcoded-ip */

/** Whether an address is on the public internet: no loopback, private, link-local, CGNAT, multicast or ULA. */
export function isPublicAddress(address: string): boolean {
  const family = isIP(address)

  if (family === 4) return !notPublicV4.check(address, 'ipv4')
  if (family !== 6) return false
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/iu.exec(address)

  if (mapped) return isPublicAddress(mapped[1]!)
  if (/^::ffff:/iu.test(address)) return false

  return !notPublicV6.check(address, 'ipv6')
}

type Resolve = (
  hostname: string,
  options: { all: true },
  callback: (error: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void,
) => void

/**
 * A DNS lookup for the socket that refuses the host unless every address it resolves to is
 * public, and hands the socket only those checked addresses, so it connects to what was checked.
 */
export function publicLookup(resolve: Resolve = dnsLookup as unknown as Resolve) {
  return (
    hostname: string,
    options: { all?: boolean },
    callback: (error: Error | null, address: string | LookupAddress[], family?: number) => void,
  ) => {
    resolve(hostname, { all: true }, (error, addresses) => {
      if (error) return callback(error, '')
      if (addresses.length === 0 || !addresses.every(({ address }) => isPublicAddress(address))) {
        return callback(new Error('icon_link_private'), '')
      }
      if (options.all) return callback(null, addresses)

      return callback(null, addresses[0]!.address, addresses[0]!.family)
    })
  }
}

export type OpenLink = (url: URL, signal: AbortSignal) => Promise<IncomingMessage>

/** One GET over https to the checked addresses only, never following a redirect on its own. */
export const openHttps =
  (accept: string, resolve?: Resolve): OpenLink =>
  (url, signal) =>
    new Promise((resolveResponse, reject) => {
      const req = request(url, {
        method: 'GET',
        lookup: publicLookup(resolve) as never,
        headers: { accept },
        signal,
      })

      req.on('response', resolveResponse)
      req.on('error', reject)
      req.end()
    })

/** The link as a URL the app may dial: https, no sign-in, and an IP literal only when public. */
function checkedUrl(raw: string): URL {
  if (!iconLinkAllowed(raw)) throw new Error('icon_link_invalid')
  const url = new URL(raw.trim())
  const host = url.hostname.replace(/^\[|\]$/gu, '')

  if (isIP(host) && !isPublicAddress(host)) throw new Error('icon_link_private')

  return url
}

export async function readCapped(
  res: AsyncIterable<Uint8Array>,
  max = ICON_FILE_MAX_BYTES,
): Promise<Buffer> {
  const parts: Uint8Array[] = []
  let size = 0

  for await (const part of res) {
    size += part.byteLength
    if (size > max) throw new Error('icon_link_too_large')
    parts.push(part)
  }

  return Buffer.concat(parts)
}

/**
 * The answer behind an https link: only public addresses, no cookies, and each of at most three
 * redirects checked again, also by `allowed`, before it is dialled.
 */
export async function openPublicLink(
  raw: string,
  open: OpenLink,
  signal: AbortSignal,
  allowed: (url: URL) => boolean = () => true,
): Promise<{ res: IncomingMessage; url: URL; type: string }> {
  let url = checkedUrl(raw)

  for (let hop = 0; ; hop += 1) {
    if (!allowed(url)) throw new Error('icon_link_unreachable')
    const res = await open(url, signal)
    const status = res.statusCode ?? 0

    if (status >= 300 && status < 400) {
      res.resume()
      const location = res.headers.location

      if (!location || hop >= MAX_REDIRECTS) throw new Error('icon_link_unreachable')
      url = checkedUrl(new URL(location, url).toString())
      continue
    }
    if (status < 200 || status >= 300) {
      res.resume()
      throw new Error('icon_link_unreachable')
    }

    return {
      res,
      url,
      type: (res.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase(),
    }
  }
}

/** Reads the image behind an https link: PNG, JPG or SVG, 512 KB and 10 seconds at most. */
export async function fetchIconLink(
  raw: string,
  open: OpenLink = openHttps(ICON_FILE_TYPES.join(', ')),
): Promise<string> {
  const { res, type } = await openPublicLink(raw, open, AbortSignal.timeout(TIMEOUT_MS))

  if (!ICON_FILE_TYPES.includes(type)) {
    res.resume()
    throw new Error('icon_link_not_image')
  }

  return `data:${type};base64,${(await readCapped(res)).toString('base64')}`
}
