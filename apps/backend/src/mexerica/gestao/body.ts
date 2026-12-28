// Reading a request body without trusting its declared length.
import { bodyMatches, EMPTY_BODY_HASH } from './channel'

export async function operationBody(request: Request, signedHash: string) {
  if (request.method === 'GET') {
    return signedHash === EMPTY_BODY_HASH &&
      Number(request.headers.get('Content-Length') ?? '0') === 0
      ? {}
      : null
  }

  return readSignedObject(request, 32 * 1024, signedHash)
}

/** The body, read as it arrives and dropped past the limit, chunked or not; null when too big. */
export async function readLimited(request: Request, max: number): Promise<Uint8Array | null> {
  const reader = request.body?.getReader()

  if (!reader) return new Uint8Array()
  const parts: Uint8Array[] = []
  let size = 0

  for (;;) {
    const { done, value } = (await reader.read()) as { done: boolean; value?: Uint8Array }

    if (done || !value) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel()

      return null
    }
    parts.push(value)
  }
  const body = new Uint8Array(size)
  let at = 0

  for (const part of parts) {
    body.set(part, at)
    at += part.byteLength
  }

  return body
}

/** The JSON object a request carries; null unless it is one, within the limit and the bytes signed. */
export async function readSignedObject(
  request: Request,
  max: number,
  signedHash: string,
): Promise<Record<string, unknown> | null> {
  const type = request.headers.get('Content-Type') ?? ''
  const length = Number(request.headers.get('Content-Length') ?? '0')

  if (!type.startsWith('application/json') || !Number.isFinite(length) || length > max) return null
  const body = await readLimited(request, max)

  if (!body || !bodyMatches(body, signedHash)) return null
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(body))

    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}
