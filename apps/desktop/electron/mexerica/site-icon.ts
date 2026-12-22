import { getDomain } from 'tldts'

import { openHttps, openPublicLink, readCapped } from './icon-link.ts'

import type { OpenLink } from './icon-link.ts'

const TIMEOUT_MS = 10_000
const PAGE_MAX_BYTES = 256 * 1024
const ICON_MAX_BYTES = 128 * 1024
const TAG_MAX_CHARS = 2000
const MAX_TAGS = 60
const MAX_ICONS = 4

/** The start of a page, where its icons are named; the rest is not read. */
async function readStart(res: AsyncIterable<Uint8Array>): Promise<string> {
  const parts: Uint8Array[] = []
  let size = 0

  for await (const part of res) {
    parts.push(part)
    size += part.byteLength
    if (size >= PAGE_MAX_BYTES) break
  }

  return Buffer.concat(parts).subarray(0, PAGE_MAX_BYTES).toString('utf8')
}

const attribute = (tag: string, name: string) =>
  new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'iu')
    .exec(tag)
    ?.slice(1)
    .find((value) => value !== undefined)

/** The icons a page names, the larger touch icon first, as absolute addresses. */
export function pageIcons(html: string, base: URL): string[] {
  const found = html
    .split(/<link(?=\s)/iu, MAX_TAGS + 1)
    .slice(1)
    .flatMap((rest) => {
      const tag = rest.slice(0, TAG_MAX_CHARS).split('>', 1)[0]!
      const rel = (attribute(tag, 'rel') ?? '').toLowerCase().split(/\s+/u)
      const href = attribute(tag, 'href')?.trim().replaceAll('&amp;', '&')
      const touch = rel.includes('apple-touch-icon')

      if (!href || !(touch || rel.includes('icon')) || !URL.canParse(href, base)) return []

      return [{ touch, url: new URL(href, base).toString() }]
    })

  return [...found.filter(({ touch }) => touch), ...found.filter(({ touch }) => !touch)]
    .map(({ url }) => url)
    .slice(0, MAX_ICONS)
}

/** The image type the bytes themselves say, whatever the site called them. */
function imageType(bytes: Buffer): string | null {
  const starts = (...head: number[]) => head.every((byte, at) => bytes[at] === byte)

  if (starts(0x89, 0x50, 0x4e, 0x47)) return 'image/png'
  if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg'
  if (starts(0, 0, 1, 0)) return 'image/x-icon'
  const text = bytes.subarray(0, 1024).toString('utf8').trimStart().toLowerCase()

  return text.startsWith('<svg') || (text.startsWith('<?xml') && text.includes('<svg'))
    ? 'image/svg+xml'
    : null
}

/**
 * The icon of the site behind a custom MCP server, read by this computer straight from that site
 * and nobody else: its host, then its own registered domain. The path, the query and any key of
 * the address are never sent. Null when the address is not public https or no icon is found.
 */
export async function siteIcon(
  address: string,
  open: OpenLink = openHttps('*/*'),
): Promise<string | null> {
  const server = URL.canParse(address.trim()) ? new URL(address.trim()) : null

  if (server?.protocol !== 'https:') return null
  const domainOf = (host: string) => getDomain(host, { allowPrivateDomains: true })
  const domain = domainOf(server.hostname)
  const sameSite = (url: URL) =>
    url.hostname === server.hostname || (domain !== null && domainOf(url.hostname) === domain)
  const signal = AbortSignal.timeout(TIMEOUT_MS)

  const image = async (url: string) => {
    const { res } = await openPublicLink(url, open, signal, sameSite)
    const bytes = await readCapped(res, ICON_MAX_BYTES)
    const type = imageType(bytes)

    return type && `data:${type};base64,${bytes.toString('base64')}`
  }
  const named = async (page: string) => {
    const { res, url, type } = await openPublicLink(page, open, signal, sameSite)

    if (type === 'text/html') return pageIcons(await readStart(res), url)
    res.resume()

    return []
  }

  for (const host of new Set([server.host, domain ?? server.host])) {
    const page = `https://${host}/`
    const icons = await named(page).catch(() => [])

    for (const url of [...icons, `${page}favicon.ico`]) {
      const found = await image(url).catch(() => null)

      if (found) return found
    }
  }

  return null
}
