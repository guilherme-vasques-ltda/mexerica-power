import { HTTPException } from 'hono/http-exception'

import { AppError } from '@/lib/errors'

import type { Context } from 'hono'
import type { ReadableStreamDefaultReader } from 'node:stream/web'

export const MAX_WEBHOOK_BODY_BYTES = 1024 * 1024

export async function readRawWebhookBody(
  c: Context,
  maxBytes = MAX_WEBHOOK_BODY_BYTES,
): Promise<Uint8Array> {
  const declared = c.req.header('content-length')

  if (
    declared !== undefined &&
    /^\d+$/.test(declared) &&
    !c.req.header('transfer-encoding') &&
    Number(declared) > maxBytes
  ) {
    throw new AppError(413, 'payload_too_large', 'Request body is too large')
  }

  const { body } = c.req.raw

  if (!body) return new Uint8Array(0)

  const reader = body.getReader() as unknown as ReadableStreamDefaultReader<Uint8Array>
  const chunks: Uint8Array[] = []
  let totalBytes = 0

  try {
    for (;;) {
      const { done, value } = await reader.read()

      if (done) break
      totalBytes += value.byteLength
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => false)
        throw new AppError(413, 'payload_too_large', 'Request body is too large')
      }
      chunks.push(value)
    }
  } catch (error) {
    if (error instanceof HTTPException && error.status === 413) {
      throw new AppError(413, 'payload_too_large', 'Request body is too large')
    }
    throw error
  }

  const combined = new Uint8Array(totalBytes)
  let offset = 0

  for (const chunk of chunks) {
    combined.set(chunk, offset)
    offset += chunk.byteLength
  }

  return combined
}

export function parseWebhookPayload(
  rawBody: Uint8Array,
  contentType: string,
  snsMessageType?: string,
): unknown {
  if (rawBody.byteLength === 0) return undefined

  const rawText = new TextDecoder().decode(rawBody)

  if (contentType.toLowerCase().includes('application/json') || snsMessageType) {
    try {
      return JSON.parse(rawText) as unknown
    } catch {
      return { raw: rawText }
    }
  }

  return { raw: rawText }
}
