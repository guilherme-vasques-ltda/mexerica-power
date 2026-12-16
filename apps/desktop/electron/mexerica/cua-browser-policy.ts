import type { BrowserPolicy, ChromeTool } from '../../src/mexerica/chrome-agent/contract.ts'

export type BrowserTarget = {
  topLevelUrl: string
  frameUrl: string
  ancestorUrls: readonly string[]
  documentId: string
  operation: ChromeTool
}

export function webOrigin(value: string): URL | undefined {
  try {
    const url = new URL(value)

    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password)
      return undefined

    return url
  } catch {
    return undefined
  }
}

/** IP literals, mDNS, local DNS names and known private suffixes require opt-in. */
function localHost(host: string): boolean {
  const name = host.toLowerCase().replace(/\.$/, '')

  return (
    name.startsWith('[') ||
    /^[\d.]+$/.test(name) ||
    !name.includes('.') ||
    /\.(?:localhost|local|internal|lan|home\.arpa)$/.test(name)
  )
}

export function normalizeOrigin(value: string): string | undefined {
  const url = webOrigin(value)

  return url && url.pathname === '/' && !url.search && !url.hash ? url.origin : undefined
}

export function allowedWebUrl(policy: BrowserPolicy, value: string): URL | undefined {
  const url = webOrigin(value)

  if (!url || (!policy.allowLocalNetwork && localHost(url.hostname))) return undefined
  if (policy.blockedOrigins.includes(url.origin) || !policy.allowedOrigins.includes(url.origin))
    return undefined

  return url
}

export function evaluateBrowserTarget(policy: BrowserPolicy, target: BrowserTarget) {
  const urls = [target.topLevelUrl, ...target.ancestorUrls, target.frameUrl]

  return target.documentId && urls.every((url) => allowedWebUrl(policy, url))
    ? { allow: true as const }
    : { allow: false as const, reason: 'ACCESS_DENIED' }
}
