import { isIP } from 'node:net'
import { isPublicAddress } from '../../../../mexerica/icon-link.ts'

export function webDestination(value: string): URL | null {
  try {
    const url = new URL(value)
    const host = url.hostname.replace(/\.$/u, '').replace(/^\[|\]$/gu, '')

    if (url.protocol !== 'https:' || url.port || url.username || url.password) return null
    if (isIP(host)) return isPublicAddress(host) && !host.includes('%') ? url : null
    if (
      !host.includes('.') ||
      /(?:^|\.)(?:localhost|local|internal|lan|home|onion)$/iu.test(host) ||
      host.endsWith('.home.arpa')
    )
      return null

    return url
  } catch {
    return null
  }
}

export function modelOrigin(value: string): string | null {
  const url = webDestination(value)

  return url && url.href === `${url.origin}/` ? url.origin : null
}
