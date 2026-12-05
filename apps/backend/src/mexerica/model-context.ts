/**
 * Text a client hands the model with a message but never shows: the part is
 * `data-model-context` with `data.text`. It joins the model's prompt and the
 * history preamble; the stored transcript keeps it as a data part, which no
 * client draws.
 */
export const MODEL_CONTEXT_PART = 'data-model-context'

export function modelContextText(part: unknown): string | null {
  if (!part || typeof part !== 'object') return null
  const value = part as { type?: unknown; data?: unknown }

  if (value.type !== MODEL_CONTEXT_PART || !value.data || typeof value.data !== 'object')
    return null
  const text = (value.data as { text?: unknown }).text

  return typeof text === 'string' && text.trim() ? text : null
}
