import { OUTSIDE_IMAGES } from './outside-images/where.ts'

import type { ImageTrust } from './external-image-policy.ts'

/** The current page and the servers this app talks to; outside the app only the page counts. */
export function currentImageTrust(): ImageTrust {
  const api = (globalThis as { api?: { webBaseUrl?: string; apiUrlSync?: () => string } }).api
  const page = 'location' in globalThis ? globalThis.location.href : 'https://local.invalid/'
  // In the browser the page's policy names the API, not the app's web address.
  const web = OUTSIDE_IMAGES === 'here' ? api?.webBaseUrl : undefined
  const serverOrigins = [web, api?.apiUrlSync?.()].filter(
    (value): value is string => typeof value === 'string' && value !== '',
  )

  return { page, serverOrigins }
}
