const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

/** Voice keys and content go only over HTTPS or to this computer itself. */
export function voiceOriginIsSafe(api: string): boolean {
  try {
    const url = new URL(api)

    return (
      url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname))
    )
  } catch {
    return false
  }
}
