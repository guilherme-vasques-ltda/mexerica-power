// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

const inputWindows = new Map([
  ['claude-haiku-5-5', 1_000_000],
  ['claude-sonnet-5-5', 1_000_000],
  ['claude-sonnet-5', 1_000_000],
  ['claude-sonnet-4-6', 1_000_000],
  ['claude-opus-5-5', 1_000_000],
  ['claude-opus-5', 1_000_000],
  ['claude-opus-4-8', 1_000_000],
  ['claude-opus-4-7', 1_000_000],
  ['claude-opus-4-6', 1_000_000],
  ['claude-opus-4-5-20251101', 200_000],
  ['claude-haiku-4-5-20251001', 200_000],
  ['claude-fable-5-2', 1_000_000],
  ['claude-fable-5-1', 1_000_000],
  ['claude-fable-5', 1_000_000],
  ['claude-mythos-5-2', 1_000_000],
  ['claude-mythos-5-1', 1_000_000],
  ['claude-mythos-5', 1_000_000],
])

export function exceedsAnthropicContext(body: Record<string, unknown>, payload: string) {
  const window = typeof body.model === 'string' ? inputWindows.get(body.model) : undefined
  const output = body.max_tokens

  if (
    window === undefined ||
    typeof output !== 'number' ||
    !Number.isSafeInteger(output) ||
    output <= 0
  )
    return false

  // A local UTF-8 transport budget, not a token count or pricing input. Leave
  // room for the response and provider framing; never rewrite the transcript.
  return Buffer.byteLength(payload) > Math.floor(window * 0.9) - output
}
