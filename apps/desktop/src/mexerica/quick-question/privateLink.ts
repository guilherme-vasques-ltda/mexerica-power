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

  if (a === 10 || a === 127 || a === 0 || (a === 100 && b >= 64 && b <= 127)) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true

  return a === 192 && b === 168
}

function mappedV4(host: string): string | undefined {
  const packed = host.split('%')[0]?.toLowerCase() ?? ''

  if (!packed.startsWith('::ffff:')) return undefined
  const rest = packed.slice('::ffff:'.length)

  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(rest)) return rest
  const parts = rest.split(':')
  const highText = parts[0] ?? ''
  const lowText = parts[1] ?? ''

  if (parts.length !== 2 || highText === '' || lowText === '') return undefined
  const high = Number.parseInt(highText, 16)
  const low = Number.parseInt(lowText, 16)

  if (!Number.isInteger(high) || !Number.isInteger(low) || high > 0xffff || low > 0xffff)
    return undefined

  return [(high >> 8) & 255, high & 255, (low >> 8) & 255, low & 255].join('.')
}

function privateV6(host: string): boolean {
  const packed = host.split('%')[0] ?? host
  const mapped = mappedV4(packed)

  if (mapped) return privateAddress(mapped)
  if (packed === '::' || packed === '::1') return true
  const head = packed.split(':').find((part) => part !== '') ?? ''
  const value = Number.parseInt(head.slice(0, 4), 16)

  if (Number.isNaN(value)) return false
  // Unique local (fc00::/7) and link-local (fe80::/10).
  if ((value & 0xfe00) === 0xfc00) return true

  return (value & 0xffc0) === 0xfe80
}
