// Google refuses a conversation whose tool calls come back without the signature it sent with them,
// and agents that speak Chat Completions do not keep it. This is the value Google documents for a
// call whose signature is not at hand: https://ai.google.dev/gemini-api/docs/thought-signatures
type Json = Record<string, unknown>

const GOOGLE_ROUTE = /^google-(?:ai-studio|vertex-ai)\//u
const UNSIGNED = { google: { thought_signature: 'skip_thought_signature_validator' } }

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The messages as a route to Google takes them; any other route gets them as they are. */
export function signedToolCalls(route: string, messages: unknown): unknown {
  if (!GOOGLE_ROUTE.test(route) || !Array.isArray(messages)) return messages

  return messages.map((message: unknown) =>
    isObject(message) && Array.isArray(message.tool_calls)
      ? {
          ...message,
          tool_calls: message.tool_calls.map((call: unknown) =>
            isObject(call) ? { extra_content: UNSIGNED, ...call } : call,
          ),
        }
      : message,
  )
}
