// Shared by the main process and the screens, so it imports nothing.
// Validates web addresses a local terminal asks to open.

const MAX_URL_LENGTH = 4096

const UNICODE_CONTROL = /\p{Cc}/u

const hasControlOrSpace = (value: string) => {
  if (UNICODE_CONTROL.test(value)) return true
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index)

    if (code <= 0x20 || code === 0x7f) return true
  }

  return false
}

/** Only plain http(s) URLs, without credentials or control characters, reach the browser. */
export function terminalBrowserUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_URL_LENGTH) return null
  if (hasControlOrSpace(raw)) return null
  let url: URL

  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  if (url.username || url.password) return null

  return url.href
}
