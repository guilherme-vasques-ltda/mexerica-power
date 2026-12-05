/** The provider events the call reads, and the items it sends back. */

export function toolOutputItem(callId: string, output: unknown) {
  return {
    type: 'conversation.item.create',
    item: { type: 'function_call_output', call_id: callId, output: JSON.stringify(output) },
  }
}

/** A provider event, read only for its type and response. */
export type ProviderEvent = { type?: string; response?: unknown }

export type FunctionCall = { callId: string; name: string; args: Record<string, unknown> }

/** The tools the voice model called in one finished response. */
export function functionCalls(response: unknown): FunctionCall[] {
  const output = (response as { output?: unknown } | null)?.output

  if (!Array.isArray(output)) return []

  return output.flatMap((entry) => {
    const item = entry as { type?: unknown; name?: unknown; call_id?: unknown; arguments?: unknown }

    if (item.type !== 'function_call' || typeof item.name !== 'string') return []
    if (typeof item.call_id !== 'string') return []
    let args: Record<string, unknown> = {}

    try {
      const parsed: unknown = JSON.parse(typeof item.arguments === 'string' ? item.arguments : '{}')

      if (parsed && typeof parsed === 'object') args = parsed as Record<string, unknown>
    } catch {
      // A broken call runs with no arguments and gets the tool's own refusal.
    }

    return [{ callId: item.call_id, name: item.name, args }]
  })
}
