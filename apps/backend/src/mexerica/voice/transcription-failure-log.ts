import { logEvent } from '@/lib/observability'

/** The reasons OpenAI documents. Any other text in those fields could quote a key or the recording. */
const LOGGED_REASONS = new Set([
  'api_error',
  'audio_too_short',
  'authentication_error',
  'billing_hard_limit_reached',
  'billing_not_active',
  'insufficient_quota',
  'invalid_api_key',
  'invalid_request_error',
  'invalid_value',
  'model_not_found',
  'permission_error',
  'rate_limit_error',
  'rate_limit_exceeded',
  'requests',
  'server_error',
  'tokens',
  'unsupported_country_region_territory',
  'unsupported_value',
])

function loggedReason(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined

  return LOGGED_REASONS.has(value) ? value : 'other'
}

/** Never the error message, which can quote part of the key. */
export function logUpstreamFailure(status: number | undefined, answer: unknown) {
  const error = (answer as { error?: { type?: unknown; code?: unknown } | null } | null)?.error

  logEvent('error', 'voice.transcription.upstream_failed', {
    upstreamStatus: status,
    upstreamErrorType: loggedReason(error?.type),
    upstreamErrorCode: loggedReason(error?.code),
  })
}
