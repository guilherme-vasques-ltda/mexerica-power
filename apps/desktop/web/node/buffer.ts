const base64 = (bytes: Uint8Array) => {
  let out = ''

  for (const byte of bytes) out += String.fromCharCode(byte)

  return btoa(out)
}

/** As much of Node's Buffer as the shared code uses. */
export class Buffer extends Uint8Array {
  static override from(value: unknown, encoding?: unknown): Buffer {
    if (typeof value !== 'string') return new Buffer(new Uint8Array(value as ArrayBuffer))
    if (encoding === 'hex')
      return new Buffer((value.match(/../gu) ?? []).map((pair) => parseInt(pair, 16)))
    if (encoding === 'base64' || encoding === 'base64url') {
      const text = atob(
        value
          .replaceAll('-', '+')
          .replaceAll('_', '/')
          .replace(/={1,2}$/u, ''),
      )

      return new Buffer(Array.from(text, (char) => char.charCodeAt(0)))
    }

    return new Buffer(new TextEncoder().encode(value))
  }
  static readonly alloc = (size: number) => new Buffer(size)
  static readonly isBuffer = (value: unknown) => value instanceof Buffer
  static readonly byteLength = (value: string | Uint8Array) =>
    typeof value === 'string' ? new TextEncoder().encode(value).length : value.byteLength
  static concat(parts: Uint8Array[]): Buffer {
    const all = new Buffer(parts.reduce((sum, part) => sum + part.length, 0))
    let at = 0

    for (const part of parts) {
      all.set(part, at)
      at += part.length
    }

    return all
  }
  override toString(encoding = 'utf8'): string {
    if (encoding === 'hex') return Array.from(this, (b) => b.toString(16).padStart(2, '0')).join('')
    if (encoding === 'base64') return base64(this)
    if (encoding === 'base64url')
      return base64(this)
        .replaceAll('+', '-')
        .replaceAll('/', '_')
        .replace(/={1,2}$/u, '')

    return new TextDecoder().decode(this)
  }
}
export default { Buffer }
