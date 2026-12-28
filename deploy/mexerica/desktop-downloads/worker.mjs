const recovery = 'desktop/recovery/current.json'
const releases =
  /^desktop\/releases\/(?:current\.json|epoch\/[1-9]\d{0,15}\/current\.json|Mexerica-\d{1,9}\.\d{1,9}\.\d{1,9}-(?:(?:arm64|x64)\.(?:zip(?:\.blockmap)?|dmg)|x64\.exe(?:\.blockmap)?|x86_64\.AppImage|amd64\.deb))$/u

function parseRange(value, size) {
  const match = /^bytes=(\d{0,16})-(\d{0,16})$/u.exec(value)

  if (!match || (!match[1] && !match[2]) || size === 0) return null
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = Math.min(size - 1, match[1] && match[2] ? Number(match[2]) : size - 1)

  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end) return null

  return { offset: start, length: end - start + 1 }
}

function headers(kind, object) {
  const result = new Headers()

  object.writeHttpMetadata(result)
  result.set('etag', object.httpEtag)
  result.set('x-content-type-options', 'nosniff')
  result.set(
    'cache-control',
    kind === 'announcement' ? 'no-store' : 'public, max-age=31536000, immutable',
  )
  result.set('content-length', String(object.size))
  if (kind === 'announcement') result.set('content-type', 'application/json')
  else result.set('accept-ranges', 'bytes')

  return result
}

export default {
  async fetch(request, env) {
    const key = new URL(request.url).pathname.slice(1)
    if (key !== recovery && !releases.test(key))
      return new Response(null, { status: 404, headers: { 'cache-control': 'no-store' } })
    if (request.method !== 'GET' && request.method !== 'HEAD')
      return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } })
    const kind = key.endsWith('.json') ? 'announcement' : 'installer'
    const bucket =
      key === recovery ? env.RECOVERY : kind === 'announcement' ? env.ANNOUNCEMENTS : env.RELEASES
    const range =
      kind === 'installer' && request.method === 'GET' ? request.headers.get('range') : null

    let object
    let bounds

    if (range !== null) {
      const before = await bucket.head(key)

      if (before) {
        bounds = parseRange(range, before.size)
        if (!bounds)
          return new Response(null, {
            status: 416,
            headers: { 'content-range': `bytes */${before.size}` },
          })
        object = await bucket.get(key, { range: bounds, onlyIf: { etagMatches: before.etag } })
        if (!object || !('body' in object)) return new Response(null, { status: 503 })
      }
    } else {
      object = request.method === 'HEAD' ? await bucket.head(key) : await bucket.get(key)
    }
    if (!object)
      return new Response(null, { status: 404, headers: { 'cache-control': 'no-store' } })
    const responseHeaders = headers(kind, object)

    if (bounds) {
      const { offset, length } = bounds

      responseHeaders.set('content-range', `bytes ${offset}-${offset + length - 1}/${object.size}`)
      responseHeaders.set('content-length', String(length))
    }

    return new Response(request.method === 'HEAD' ? null : object.body, {
      status: bounds ? 206 : 200,
      headers: responseHeaders,
    })
  },
}
