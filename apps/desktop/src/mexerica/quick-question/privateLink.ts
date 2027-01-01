/** A link that must not leave this computer: user info, a private name, or a private address. */
export function privateLink(address: string): boolean {
  let url: URL

  try {
    url = new URL(address)
  } catch {
    return true
  }
  if (url.username || url.password) return true
  const host = url.hostname.replace(/^\[/, '').replace(/\]$/, '').toLowerCase().replace(/\.$/, '')

  if (!host || host === 'localhost') return true
  if (host.includes(':')) return privateAddress(host)
  if (!host.includes('.')) return true
  if (host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.lan')) return true

  return privateAddress(host)
}

function privateAddress(host: string): boolean {
  if (host.includes(':')) return privateV6(host)

  const parts = host.split('.').map((part) => Number(part))

  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255))
    return false
  const [a, b] = parts as [number, number, number, number]

  if (a === 10 || a === 127 || a === 0) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true

  return a === 192 && b === 168
}

function privateV6(host: string): boolean {
  const packed = host.split('%')[0] ?? host

  if (packed === '::' || packed === '::1') return true
  const head = packed.split(':').find((part) => part !== '') ?? ''
  const value = Number.parseInt(head.slice(0, 4), 16)

  if (Number.isNaN(value)) return false
  // Unique local (fc00::/7) and link-local (fe80::/10).
  if ((value & 0xfe00) === 0xfc00) return true

  return (value & 0xffc0) === 0xfe80
}
