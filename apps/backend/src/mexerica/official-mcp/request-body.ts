import { AppError } from '@/lib/errors'

const MAX_BODY_BYTES = 1024 * 1024

export async function readBody(req: Request): Promise<Uint8Array> {
  const declared = Number(req.headers.get('content-length'))
  const tooLarge = () =>
    new AppError(413, 'payload_too_large', 'MCP proxy request body exceeds 1 MiB limit.')

  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) throw tooLarge()
  const reader = req.body?.getReader() as ReadableStreamDefaultReader<Uint8Array> | undefined

  if (!reader) return new Uint8Array(0)
  const chunks: Uint8Array[] = []
  let total = 0

  for (;;) {
    const { done, value } = await reader.read()

    if (done) break
    total += value.byteLength
    if (total > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => {})
      throw tooLarge()
    }
    chunks.push(value)
  }

  return Buffer.concat(chunks, total)
}
