import type { AutomationOffer } from '@/mexerica/automation-permissions/decide'
import type { ToolRisk } from '@/mexerica/outside-signals/tool-declaration'

export type PreviewToolCall = {
  title: string
  input?: unknown
  risk?: ToolRisk
  /** What the owner may allow this automation for good, from this very card (MEP-1790). */
  automation?: AutomationOffer
}

const SHOWN_INPUT_CHARS = 8000

/** A call as a list of waits carries it: what it was given is cut long, so a snapshot stays small. */
export function previewToolCall(title: string, input: unknown): PreviewToolCall {
  if (input === undefined) return { title }
  const text = JSON.stringify(input) ?? ''

  return {
    title,
    input: text.length > SHOWN_INPUT_CHARS ? `${text.slice(0, SHOWN_INPUT_CHARS)}…` : input,
  }
}
