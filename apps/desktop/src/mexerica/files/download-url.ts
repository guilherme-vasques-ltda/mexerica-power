// Where a bot file's bytes may be fetched from (MEP-180): the server's answer names the link, and
// only the app's own server ticket route or a signed https bucket link on a public host is taken.

const TICKET_PATH = /^\/mexerica-storage\/objects\/[\w.-]+$/u

/** IPv4 ranges that are this machine, a private network, link-local, shared or not unicast. */
const PRIVATE_V4: [number, number, number][] = [
  [0, 0, 255],
  [10, 0, 255],
  [100, 64, 127],
  [127, 0, 255],
  [169, 254, 254],
  [172, 16, 31],
  [192, 168, 168],
]

function ipv4Private(host: string): boolean {
  const parts = host.split('.').map(Number)

  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part))) return false
  const [a, b] = parts as [number, number]

  return a >= 224 || PRIVATE_V4.some(([first, low, high]) => a === first && b >= low && b <= high)
}

function ipv6Private(ip: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/u.exec(ip)?.[1]

  if (mapped) return ipv4Private(mapped)

  return ip.startsWith('::ffff:') || ip === '::' || ip === '::1' || /^f[c-f]/u.test(ip)
}

const LOCAL_SUFFIXES = ['.localhost', '.local', '.internal', '.lan', '.home.arpa']

/** A host that is this machine, its network or a name only a local network resolves. */
export function privateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/u, '')

  if (host.startsWith('[')) return ipv6Private(host.slice(1, -1))
  if (/^[\d.]+$/u.test(host)) return ipv4Private(host)

  return (
    !host.includes('.') || host === 'localhost' || LOCAL_SUFFIXES.some((end) => host.endsWith(end))
  )
}

function onServer(url: URL, server: URL): boolean {
  const prefix = server.pathname.replace(/\/$/u, '')

  return (
    !url.search &&
    url.pathname.startsWith(`${prefix}/`) &&
    TICKET_PATH.test(url.pathname.slice(prefix.length))
  )
}

/**
 * The link to fetch, or null: on the app's server only /mexerica-storage/objects/<ticket>, and
 * elsewhere only https on a public host, never with credentials in it.
 */
export function downloadUrl(raw: unknown, server: string): string | null {
  if (typeof raw !== 'object' || raw === null) return null
  const link = (raw as { url?: unknown }).url

  if (typeof link !== 'string') return null
  try {
    const url = new URL(link)
    const base = new URL(server)

    if (url.username || url.password || url.hash) return null
    if (url.origin === base.origin) return onServer(url, base) ? url.toString() : null

    return url.protocol === 'https:' && !privateHost(url.hostname) ? url.toString() : null
  } catch {
    return null
  }
}
