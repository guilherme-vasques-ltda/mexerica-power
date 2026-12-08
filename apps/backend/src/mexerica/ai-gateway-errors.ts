/* The errors IA do Mexerica answers with: its own codes and words, never the provider's. */

const errors = {
  limit: [429, 'mexerica_ai_limit', 'You have used today’s IA do Mexerica allowance.'],
  exhausted: [503, 'mexerica_ai_exhausted', 'IA do Mexerica is unavailable until tomorrow.'],
  tooLarge: [413, 'mexerica_ai_too_large', 'This request is larger than IA do Mexerica allows.'],
  busy: [429, 'mexerica_ai_busy', 'IA do Mexerica is busy. Try again in a moment.'],
  badRequest: [400, 'mexerica_ai_bad_request', 'IA do Mexerica could not handle this request.'],
  unknownModel: [400, 'mexerica_ai_unknown_model', 'Choose an IA do Mexerica model.'],
  unavailable: [502, 'mexerica_ai_unavailable', 'IA do Mexerica is unavailable right now.'],
} as const

type ErrorKind = keyof typeof errors

export const errorBody = (kind: ErrorKind) => ({
  error: { message: errors[kind][2], type: 'mexerica_ai_error', code: errors[kind][1] },
})

export function aiErrorResponse(kind: ErrorKind, extra: Record<string, string> = {}): Response {
  return Response.json(errorBody(kind), {
    status: errors[kind][0],
    headers: { 'cache-control': 'no-store', ...extra },
  })
}

export function upstreamError(status: number): ErrorKind {
  if (status === 429) return 'busy'
  if (status === 400 || status === 413 || status === 422) return 'badRequest'

  return 'unavailable'
}
