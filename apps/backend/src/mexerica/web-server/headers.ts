// What every answer of the page's server carries.
import type { WebServerConfig } from '@/config/web'

/** Google's profile pictures: the address comes from the account, never from a message. */
const PROFILE_PICTURES = [3, 4, 5, 6].map((n) => `https://lh${String(n)}.googleusercontent.com`)

/** Pictures, video and audio come from named origins only; any other site opens in its own tab. */
function pagePolicy({ apiPublicUrl, storageOrigin }: PageOrigins) {
  const storage = storageOrigin ? [storageOrigin] : []
  const local = ["'self'", 'data:', 'blob:']

  return [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    ['img-src', ...local, new URL(apiPublicUrl).origin, ...storage, ...PROFILE_PICTURES].join(' '),
    // Video and audio play from the storage's short lived address, as pictures do.
    ['media-src', ...local, ...storage].join(' '),
    "font-src 'self' data:",
    "connect-src 'self'",
    "worker-src 'self' blob:",
    "frame-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ')
}

export type PageOrigins = Pick<WebServerConfig, 'apiPublicUrl' | 'storageOrigin'>

const COMMON = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'strict-transport-security': 'max-age=31536000',
  'x-frame-options': 'DENY',
  'cross-origin-opener-policy': 'same-origin',
}

export const pageHeaders = (origins: PageOrigins) => ({
  ...COMMON,
  'content-security-policy': pagePolicy(origins),
})

/** Data, never a document: opened directly it runs nothing and loads nothing. */
export const DATA_HEADERS = {
  ...COMMON,
  'cache-control': 'no-store',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'; sandbox",
  'cross-origin-resource-policy': 'same-origin',
}

export function refusal(
  status: number,
  code: string,
  message: string,
  extra: ConstructorParameters<typeof Headers>[0] = {},
  details?: Record<string, unknown>,
) {
  const headers = new Headers({ ...DATA_HEADERS, 'content-type': 'application/json' })

  new Headers(extra).forEach((value, name) => headers.append(name, value))

  return new Response(JSON.stringify({ error: { code, message, details } }), { status, headers })
}
