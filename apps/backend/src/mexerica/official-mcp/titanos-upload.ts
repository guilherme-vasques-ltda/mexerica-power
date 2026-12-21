import { createHash, createHmac } from 'node:crypto'

import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { pinnedFetch } from '@/lib/net/safe-outbound'

import { readJson } from './http'
import { OFFICIAL_MCP_PROVIDERS } from './providers'

export const mediaLimit = 5 * 1024 * 1024
const endpoint = OFFICIAL_MCP_PROVIDERS.titanos.resource
const uuid = z.string().uuid()
const receipt = z.object({ upload_id: uuid, status: z.literal('completed'), asset_id: uuid })
const intent = z.object({
  upload_id: uuid,
  status: z.enum(['awaiting_confirmation', 'ready', 'processing', 'completed', 'expired']),
  expires_at: z.string().datetime(),
  confirmation_path: z.string().optional(),
  asset_id: uuid.optional(),
})
const envelope = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.literal(1),
  error: z.never().optional(),
  result: z.object({
    isError: z.literal(false).optional(),
    structuredContent: z.object({ result: z.object({ data: intent }) }),
  }),
})

export type Selection = {
  teamId: string
  userId: string
  connection: string
  botId: string
  selection: string
}
type Authorize = () => Promise<{ bearer: string; proof: string }>
const refused = () => new AppError(409, 'titanos_media_unavailable', 'Media transfer unavailable')

async function describeImage(bytes: Uint8Array) {
  if (!bytes.length || bytes.length > mediaLimit) throw refused()
  const image = new Bun.Image(bytes, { maxPixels: 8192 * 8192 })
  const { format } = await image.metadata().catch(() => {
    throw refused()
  })

  if (!['png', 'jpeg', 'webp'].includes(format)) throw refused()
  await image
    .resize(1, 1)
    .png()
    .bytes()
    .catch(() => {
      throw refused()
    })

  return {
    mime_type: `image/${format}`,
    size_bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  }
}

export async function transferMedia(
  choice: Selection,
  step: string,
  bytes: Uint8Array,
  authorize: Authorize,
  fetcher: typeof pinnedFetch = pinnedFetch,
) {
  const preparing = step === 'prepare'

  if (!preparing && !uuid.safeParse(step).success) throw refused()
  const file = await describeImage(bytes)
  const { bearer, proof } = await authorize()
  const { teamId, userId, connection, botId, selection } = choice
  const ref = (...parts: string[]) =>
    createHmac('sha256', proof)
      .update(JSON.stringify([teamId, userId, connection, botId, ...parts]))
      .digest('hex')
  const bot_ref = ref('bot')
  const file_ref = ref('file', selection, file.sha256, String(file.size_bytes), file.mime_type)
  const refs = { 'X-Titanos-Bot-Ref': bot_ref, 'X-Titanos-File-Ref': file_ref }
  const headers = { Authorization: `Bearer ${bearer}`, 'X-Titanos-Integration-Proof': proof }
  const operation = preparing
    ? {
        name: 'prepare_media_library_upload',
        arguments: { bot_ref, file_ref, ...file, idempotency_key: ref('intent', selection) },
      }
    : { name: 'get_media_library_upload', arguments: { upload_id: step } }
  const response = await fetcher(endpoint, {
    method: 'POST',
    signal: AbortSignal.timeout(15000),
    headers: {
      ...headers,
      ...(preparing ? {} : refs),
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'titanos_call_tool', arguments: operation },
    }),
  })
  const parsed = envelope.safeParse(await readJson(response))

  if (response.status !== 200 || !parsed.success) throw refused()
  const data = parsed.data.result.structuredContent.result.data
  const uploadId = data.upload_id

  if (preparing) {
    if (
      data.status !== 'awaiting_confirmation' ||
      data.confirmation_path !== `/conta/mcp/autorizar?media_upload=${uploadId}`
    )
      throw refused()
  } else if (uploadId !== step) throw refused()
  if (data.status === 'completed' && data.asset_id)
    return { status: 'completed', assetId: data.asset_id }
  if (Date.parse(data.expires_at) <= Date.now()) throw refused()
  if (data.status === 'awaiting_confirmation' || data.status === 'processing')
    return { status: data.status, uploadId }
  if (data.status !== 'ready') throw refused()
  const current = await authorize()

  if (
    current.bearer !== bearer ||
    current.proof !== proof ||
    Date.parse(data.expires_at) <= Date.now()
  )
    throw refused()
  const put = await fetcher(`${endpoint}/media-library/uploads/${uploadId}/content`, {
    method: 'PUT',
    signal: AbortSignal.timeout(30000),
    body: bytes,
    headers: {
      ...headers,
      ...refs,
      'Content-Type': file.mime_type,
      'Content-Length': String(bytes.length),
    },
  })
  const result = receipt.safeParse((await readJson(put))?.data)

  if (put.status !== 200 || !result.success || result.data.upload_id !== uploadId) throw refused()

  return { status: 'completed', assetId: result.data.asset_id }
}
