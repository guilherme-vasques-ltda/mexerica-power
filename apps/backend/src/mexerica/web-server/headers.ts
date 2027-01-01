// What every answer of the page's server carries.

const PAGE_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  // Video and audio play from the storage's short lived address, as pictures do.
  "media-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "frame-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ')

const COMMON = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'strict-transport-security': 'max-age=31536000',
  'x-frame-options': 'DENY',
  'cross-origin-opener-policy': 'same-origin',
}

export const PAGE_HEADERS = { ...COMMON, 'content-security-policy': PAGE_POLICY }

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
