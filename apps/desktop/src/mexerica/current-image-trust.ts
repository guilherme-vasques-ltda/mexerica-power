import type { ImageTrust } from './external-image-policy.ts'

/** The current page and the servers this app talks to; outside the app only the page counts. */
export function currentImageTrust(): ImageTrust {
  const api = (globalThis as { api?: { webBaseUrl?: string; apiUrlSync?: () => string } }).api
  const page = 'location' in globalThis ? globalThis.location.href : 'https://local.invalid/'
  const serverOrigins = [api?.webBaseUrl, api?.apiUrlSync?.()].filter(
    (value): value is string => typeof value === 'string' && value !== '',
  )

  return { page, serverOrigins }
}
