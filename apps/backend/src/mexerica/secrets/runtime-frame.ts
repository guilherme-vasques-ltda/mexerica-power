// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { redactSignedTokens } from '@/lib/claude-code-preview/mcp-token'

type Content = { text?: unknown }
type Frame = {
  params?: { update?: { sessionUpdate?: unknown; content?: Content | null } | null } | null
} | null

/** The content of a frame that carries one piece of the agent's text or thoughts. */
function streamedContent(frame: Frame): Content | undefined {
  const update = frame?.params?.update
  const kind = update?.sessionUpdate

  if (kind !== 'agent_message_chunk' && kind !== 'agent_thought_chunk') return undefined

  return update?.content ?? undefined
}

/**
 * Parses a runtime frame without the tokens this backend signed. A piece of streamed text may end
 * inside one: that end is left as it came, for whoever joins the pieces to mask it whole.
 */
export function parseRuntimeFrame(data: string): unknown {
  const clean = redactSignedTokens(data)
  const frame = JSON.parse(clean) as Frame

  if (clean === data) return frame
  const masked = streamedContent(frame)
  const text = masked && streamedContent(JSON.parse(data) as Frame)?.text

  if (masked && typeof text === 'string') masked.text = redactSignedTokens(text, true)

  return frame
}
