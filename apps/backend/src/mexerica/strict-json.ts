// Reading JSON a client sent, where two parsers must never disagree about it: a
// repeated key, a prototype key or an unexpected shape is refused, not resolved.

/**
 * Whether any object in JSON text names one key twice, which parsers resolve differently.
 * An unterminated string ends the scan; JSON.parse is what refuses invalid text.
 */
export function hasDuplicateKeys(text: string): boolean {
  const scopes: (Set<string> | null)[] = []
  let expectKey = false

  let i = 0

  while (i < text.length) {
    const char = text[i]

    if (char === '"') {
      let end = i + 1

      while (end < text.length && text[end] !== '"') end += text[end] === '\\' ? 2 : 1
      if (end >= text.length) return false
      const keys = scopes.at(-1)

      if (keys && expectKey) {
        const key = JSON.parse(text.slice(i, end + 1)) as string

        if (keys.has(key)) return true
        keys.add(key)
        expectKey = false
      }
      i = end
    } else if (char === '{') {
      scopes.push(new Set())
      expectKey = true
    } else if (char === '[') {
      scopes.push(null)
    } else if (char === '}' || char === ']') {
      scopes.pop()
    } else if (char === ',') {
      expectKey = scopes.at(-1) instanceof Set
    }
    i += 1
  }

  return false
}

/** Keys that name an object's prototype machinery; JSON.parse keeps them as own keys. */
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

export type StrictJsonRead =
  | { ok: true; value: Record<string, unknown> }
  | {
      ok: false
      reason:
        | 'too_large'
        | 'not_utf8'
        | 'not_json'
        | 'not_object'
        | 'array'
        | 'duplicate_key'
        | 'forbidden_key'
        | 'too_deep'
    }

type Problem = Exclude<StrictJsonRead, { ok: true }>['reason']

function shapeProblem(value: unknown, depth: number, maxDepth: number): Problem | null {
  if (Array.isArray(value)) return 'array'
  if (typeof value !== 'object' || value === null) return null
  if (depth > maxDepth) return 'too_deep'
  if (Object.getPrototypeOf(value) !== Object.prototype) return 'not_object'
  for (const key of Object.keys(value)) {
    if (FORBIDDEN_KEYS.has(key)) return 'forbidden_key'
    const problem = shapeProblem((value as Record<string, unknown>)[key], depth + 1, maxDepth)

    if (problem) return problem
  }

  return null
}

/**
 * One JSON object from raw bytes: the size is checked before decoding, the text
 * must be valid UTF-8 with no byte order mark, and no object at any level may repeat
 * a key, use a prototype key, hold an array or nest past `maxDepth` (the top is 1).
 */
export function readStrictJsonObject(
  body: Uint8Array,
  limits: { maxBytes: number; maxDepth: number },
): StrictJsonRead {
  if (body.byteLength > limits.maxBytes) return { ok: false, reason: 'too_large' }
  let text: string

  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(body)
  } catch {
    return { ok: false, reason: 'not_utf8' }
  }
  let parsed: unknown

  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, reason: 'not_json' }
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ok: false, reason: 'not_object' }
  }
  if (hasDuplicateKeys(text)) return { ok: false, reason: 'duplicate_key' }
  const problem = shapeProblem(parsed, 1, limits.maxDepth)

  return problem
    ? { ok: false, reason: problem }
    : { ok: true, value: parsed as Record<string, unknown> }
}

/**
 * A request body of at most `maxBytes`, read chunk by chunk so a larger one is
 * never held whole; null when it is larger.
 */
export async function readCappedBody(
  request: Request,
  maxBytes: number,
): Promise<Uint8Array | null> {
  const declared = Number(request.headers.get('content-length') ?? '0')

  if (!Number.isFinite(declared) || declared > maxBytes) return null
  if (!request.body) return new Uint8Array()
  const reader = (request.body as ReadableStream<Uint8Array>).getReader()
  const chunks: Uint8Array[] = []
  let total = 0

  for (;;) {
    const { done, value } = await reader.read()

    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel().catch(() => null)

      return null
    }
    chunks.push(value)
  }
  const body = new Uint8Array(total)
  let offset = 0

  for (const chunk of chunks) {
    body.set(chunk, offset)
    offset += chunk.byteLength
  }

  return body
}
