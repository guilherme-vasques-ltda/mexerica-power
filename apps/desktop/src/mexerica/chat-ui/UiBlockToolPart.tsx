import { MessageResponse } from '../../components/agent/MessageResponse'
import { ToolPartView } from '../../components/agent/panel/ToolPartView'

import { resolveUiBlock } from './resolveUiBlock'
import { UiBlockLoading, UiBlockView } from './UiBlock'

import type { ToolPart } from '../../components/agent/panel/parts'

const withoutLabel = (input: unknown): unknown => {
  if (!input || typeof input !== 'object') return input
  const { label: _label, ...block } = input as Record<string, unknown>

  return block
}

const isEvidenceCheck = (value: unknown): boolean =>
  Boolean(
    value && typeof value === 'object' && (value as { type?: unknown }).type === 'evidence-check',
  )

/** A `render_ui` call: its block, its fallback when this app cannot draw it, else the tool row. */
export function UiBlockToolPart({ part, now }: { part: ToolPart; now: number }) {
  if (part.state === 'output-error') return <ToolPartView part={part} now={now} />
  const done = part.state === 'output-available'
  const input = withoutLabel(part.input)

  // Evidence checks must wait for the server-verified output before rendering any badge.
  if (!done && isEvidenceCheck(input)) return <UiBlockLoading />
  // The server echoes the validated block with its fallback; the input draws other blocks while streaming.
  const resolved = resolveUiBlock(done ? part.output : input)

  if (resolved.kind === 'block')
    return <UiBlockView block={resolved.block} Markdown={MessageResponse} />
  if (resolved.kind === 'fallback') return <MessageResponse>{resolved.markdown}</MessageResponse>

  return done ? <ToolPartView part={part} now={now} /> : <UiBlockLoading />
}
