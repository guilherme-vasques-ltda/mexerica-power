import { redactSecrets, sha256Hex } from '@/lib/journal'

import { fingerprint, INPUT_PREVIEW_CHARS, OUTPUT_PREVIEW_CHARS, stableSerialize } from './helpers'

import type { ToolAuthorization } from './types'
import type { AuditEventType, JsonValue } from '@/lib/journal'

/** Read past the cut and masked first, so a key that crosses the limit is masked whole. */
const REDACTION_MARGIN = 4000

async function maskedPreview(text: string, limit: number) {
  const { redacted, redactedCount } = await redactSecrets(
    text.slice(0, limit + REDACTION_MARGIN).toWellFormed(),
  )

  return { text: redacted.slice(0, limit).toWellFormed(), redactedCount }
}

/** Internal surface AgentJournal hands to the capture helpers below. */
export type JournalContext = {
  appendOpen: (
    type: AuditEventType,
    payload: JsonValue,
    idParts?: { toolCallId?: string },
  ) => Promise<void>
  authorization: () => Promise<ToolAuthorization | null>
}

export async function captureToolIntent(
  ctx: JournalContext,
  input: { toolName: string; toolCallId: string; input: unknown },
): Promise<void> {
  const serialized = stableSerialize(input.input)
  const shown = await maskedPreview(serialized.text, INPUT_PREVIEW_CHARS)
  const authorization = await ctx.authorization()

  await ctx.appendOpen(
    'tool_call_intent',
    {
      toolName: input.toolName,
      inputRedacted: shown.text,
      redactionCount: shown.redactedCount,
      ...(serialized.text.length > INPUT_PREVIEW_CHARS ? { inputTruncated: true } : {}),
      hashAlg: serialized.alg,
      ...(authorization ? { authorization } : {}),
      ...fingerprint(serialized.text),
    },
    { toolCallId: input.toolCallId },
  )
}

export async function captureToolResult(
  ctx: JournalContext,
  result: {
    toolName: string
    toolCallId: string
    success: boolean
    output: unknown
    durationMs: number
  },
): Promise<void> {
  const serialized = stableSerialize(result.output)
  const preview = await maskedPreview(
    typeof result.output === 'string' ? result.output : serialized.text,
    OUTPUT_PREVIEW_CHARS,
  )

  await ctx.appendOpen(
    'tool_call_result',
    {
      toolName: result.toolName,
      success: result.success,
      durationMs: result.durationMs,
      outputHash: sha256Hex(serialized.text),
      outputBytes: Buffer.byteLength(serialized.text, 'utf8'),
      outputPreview: preview.text,
      hashAlg: serialized.alg,
    },
    { toolCallId: result.toolCallId },
  )
}
