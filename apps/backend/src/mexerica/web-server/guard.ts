// `/api` is for this page alone: a header a form cannot send, the exact origin, and the browser's
// own word that the request is same-origin. Another subdomain is another origin.

export function isFromThisPage(request: Request, origin: string): boolean {
  const from = request.headers.get('origin')

  if (request.headers.get('host') !== new URL(origin).host) return false
  if (request.headers.get('x-mexerica-web') !== '1') return false
  if (request.headers.get('sec-fetch-site') !== 'same-origin') return false
  if (from !== null) return from === origin

  // A browser may leave `Origin` out of a same-origin read, never out of a write.
  return request.method === 'GET' || request.method === 'HEAD'
}
