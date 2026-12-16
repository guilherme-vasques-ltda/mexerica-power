import type { ToolResult } from '@/lib/mcp/protocol'

/** The model receives the reply. Stored UI frames omit screenshots and private replies. */
export function deviceOutputFrame(toolCallId: string, result: ToolResult, privateOutput: boolean) {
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
    output: privateOutput
      ? { ok: true }
      : result.content.map((part) =>
          part.type === 'image' ? { type: 'image', mimeType: part.mimeType } : part,
        ),
  }
}
