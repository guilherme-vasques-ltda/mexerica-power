// OpenCode 1.x asks about a call through the dispatcher with an empty input, a moment before the
// update that says which tool it runs. Decided at once, every such call would be an unknown one.
import { UNRESOLVED_DISPATCH, dispatchedToolName } from './permission-name'

import type { OpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-acp-session'
import type { KnownTool } from '@/lib/claude-code-preview/unattended-permission'

const SETTLE_MS = 1000
const POLL_MS = 10

/**
 * What the call's own updates say of it, waiting briefly for them while the request leaves the
 * dispatched tool unknown. One still unknown then is returned as it is: it keeps the strictest rule.
 */
export async function settledCall(
  { toolCall }: OpenAbPermissionRequest,
  read: (toolCallId: string) => KnownTool | undefined,
  waitMs = SETTLE_MS,
): Promise<KnownTool | undefined> {
  const deadline = Date.now() + waitMs

  for (;;) {
    const known = read(toolCall.toolCallId)
    const name = known?.mcpToolName ?? null

    if (
      dispatchedToolName(name, toolCall, known).name !== UNRESOLVED_DISPATCH ||
      Date.now() >= deadline
    )
      return known
    await new Promise((resolve) => setTimeout(resolve, POLL_MS))
  }
}
