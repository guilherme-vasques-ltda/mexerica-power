/** The provider events the call reads, and the items it sends back. */

export function toolOutputItem(callId: string, output: unknown) {
  return {
    type: 'conversation.item.create',
    item: { type: 'function_call_output', call_id: callId, output: JSON.stringify(output) },
  }
}

/** A provider event, read only for its type, its response and the category of its error. */
export type ProviderEvent = { type?: string; response?: unknown; error?: unknown }

/** The tools that act; every other one only reads, and what it read is never a reason to act. */
const ACTING_TOOLS = new Set(['send_to_bot', 'answer_approval', 'end_call'])

/** Whether any of these calls read the chat or the Bot's state, or is not a tool the call knows. */
export const readsAnything = (calls: FunctionCall[]) =>
  calls.some((call) => !ACTING_TOOLS.has(call.name))

export type ProviderErrorKind = 'ignorable' | 'recoverable' | 'fatal'

const FATAL_MARKS = ['expired', 'api_key', 'authentication', 'permission', 'quota', 'rate_limit']

/**
 * What a provider error means for the call, from its code and type only: its text may echo the
 * credential and is never read, kept or shown.
 */
export function providerErrorKind(event: ProviderEvent): ProviderErrorKind {
  const error = event.error as { code?: unknown; type?: unknown } | null | undefined
  const code = typeof error?.code === 'string' ? error.code.toLowerCase() : ''
  const type = typeof error?.type === 'string' ? error.type.toLowerCase() : ''

  // A cancel that came after its response had ended.
  if (code === 'response_cancel_not_active') return 'ignorable'

  return FATAL_MARKS.some((mark) => code.includes(mark) || type.includes(mark))
    ? 'fatal'
    : 'recoverable'
}

/** How long a response the call asked for may take to begin before the call stops waiting for it. */
export const RESPONSE_START_MS = 15_000
/** This many refusals in a row, with no response begun between them, end the call. */
export const MAX_REFUSALS = 3

/**
 * Whether the provider owes the call a response: one asked for and not yet begun or refused, or
 * one begun and not yet done. While it does, the Bot's news waits and silence is not counted.
 */
export class ResponseWait {
  private asked: number | undefined
  private active = false
  private refusals = 0
  private now: () => number

  constructor(now: () => number = Date.now) {
    this.now = now
  }

  get busy() {
    return this.active || (this.asked !== undefined && this.now() - this.asked < RESPONSE_START_MS)
  }

  /** The call sent `response.create`. */
  requested() {
    this.asked = this.now()
  }

  created() {
    this.asked = undefined
    this.active = true
    this.refusals = 0
  }

  done() {
    this.active = false
  }

  /**
   * A provider error: nothing asked for is awaited any more. Says whether the call must end, and
   * whether a response the call had asked for was lost and is worth asking for again.
   */
  failed(event: ProviderEvent): { end: boolean; lost: boolean } {
    const kind = providerErrorKind(event)

    if (kind === 'ignorable') return { end: false, lost: false }
    const lost = this.asked !== undefined

    this.asked = undefined
    this.refusals++

    return { end: kind === 'fatal' || this.refusals >= MAX_REFUSALS, lost }
  }
}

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
