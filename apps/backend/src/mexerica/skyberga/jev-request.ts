// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
const MAX_BYTES = 32 * 1024

export async function read(
  request: Pick<Request, 'headers' | 'body'>,
  maxBytes = MAX_BYTES,
): Promise<unknown> {
  const size = request.headers.get('content-length')

  if (size !== null && Number(size) > maxBytes) throw new RangeError('JSON payload too large')
  if (!request.body) throw new SyntaxError('Missing JSON payload')
  const reader = request.body.getReader()
  const pieces: Uint8Array[] = []
  let bytes = 0

  try {
    for (;;) {
      const { done, value } = await reader.read()

      if (done) break
      if (!(value instanceof Uint8Array)) throw new TypeError('Invalid JSON payload chunk')
      bytes += value.byteLength
      if (bytes > maxBytes) throw new RangeError('JSON payload too large')
      pieces.push(value)
    }

    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(pieces)))
  } finally {
    void reader.cancel().catch(() => undefined)
  }
}
