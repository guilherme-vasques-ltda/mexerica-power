export function isLoopbackHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]'
}

// Registered redirect targets must be HTTPS, or loopback HTTP for native MCP
// clients — anything else (malformed, custom schemes) is rejected up front so
// it can never become a redirect target after consent.
export function isAllowedRedirectUri(value: string): boolean {
  try {
    const url = new URL(value)

    return url.protocol === 'https:' || (url.protocol === 'http:' && isLoopbackHost(url.hostname))
  } catch {
    return false
  }
}
