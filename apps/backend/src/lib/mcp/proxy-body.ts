// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AppError } from '@/lib/errors'
import { readCappedBody } from '@/mexerica/strict-json'

/** Reads a proxied request body, refusing one above the limit. */
export async function readBoundedBody(req: Request, maxBytes: number): Promise<Uint8Array> {
  const body = await readCappedBody(req, maxBytes)

  if (!body)
    throw new AppError(413, 'payload_too_large', 'MCP proxy request body exceeds 1 MiB limit.')

  return body
}
