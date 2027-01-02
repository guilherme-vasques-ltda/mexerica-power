import { readCatalogJson } from '../../local-runtime/compatible-model-list.ts'

const rejectionCodes = new Set([
  'unsupported_image',
  'invalid_image',
  'invalid_image_format',
  'invalid_image_url',
  'image_parse_error',
  'image_too_large',
  'image_too_small',
])
const imageParam = /^input\[\d+\]\.content\[\d+\]\.(?:type|image_url)$/u

export async function rejectedResponsesImage(upstream: Response, contentType?: string) {
  if (![400, 422].includes(upstream.status) || contentType !== 'application/json') return false
  const reply = (await readCatalogJson(upstream, 4096).catch(() => null)) as {
    usage?: unknown
    error?: { type?: unknown; code?: unknown; param?: unknown; message?: unknown }
  } | null
  const error = reply?.error

  if (reply?.usage !== undefined || error?.type !== 'invalid_request_error') return false
  if (typeof error.code === 'string' && rejectionCodes.has(error.code)) return true

  return (
    error.code === 'unsupported_value' &&
    typeof error.param === 'string' &&
    imageParam.test(error.param) &&
    typeof error.message === 'string' &&
    /\bdoes not support images?\b/iu.test(error.message)
  )
}
