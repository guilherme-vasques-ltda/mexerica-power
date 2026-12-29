// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { withoutImageData } from '@/mexerica/tool-images'

import type { ToolResult } from '@/lib/mcp/protocol'

/** The model receives the reply. Stored UI frames omit screenshots and private replies. */
export function deviceOutputFrame(
  toolCallId: string,
  result: ToolResult,
  privateOutput: boolean | 'skyberga',
) {
  if (privateOutput === 'skyberga') {
    return result.isError
      ? { type: 'tool-output-error', toolCallId, errorText: 'Device call failed' }
      : { type: 'tool-output-available', toolCallId, output: { completed: true } }
  }

  if (result.isError) {
    return {
      type: 'tool-output-error',
      toolCallId,
      errorText: privateOutput
        ? 'Computer Use failed on the device.'
        : result.content.map((part) => (part.type === 'text' ? part.text : '')).join('\n'),
    }
  }

  return {
    type: 'tool-output-available',
    toolCallId,
    output: privateOutput ? { ok: true } : withoutImageData(result.content),
  }
}
