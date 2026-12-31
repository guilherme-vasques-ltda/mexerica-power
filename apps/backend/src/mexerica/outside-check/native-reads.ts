// Pages the agent opened with its own tool. The text never passes the server first, so the Bot has
// already read it: the person is warned, and the rest of the turn asks.
import { CLAUDE_WEB_TOOLS, textsOf } from '@/mexerica/outside-signals/tool-result'

import { readCheck } from './wiring'

import type { PreviewAgentUpdate } from '@/lib/claude-code-preview/preview-agent-update'
import type { ReadCheck, Reader } from './wiring'

type ToolUpdate = Extract<PreviewAgentUpdate, { kind: 'tool' }>

export function watchNativeReads(
  reader: Reader,
  warn: (update: ToolUpdate) => void,
  check: ReadCheck = readCheck(reader),
) {
  const waiting = new Set<Promise<void>>()

  return {
    tool(update: ToolUpdate) {
      const { acpCall, status, rawOutput, outsideSignals } = update

      if (!check.on() || !acpCall?.tool || !CLAUDE_WEB_TOOLS.has(acpCall.tool)) return
      if (status !== 'completed' || rawOutput === undefined) return
      const known = (outsideSignals?.length ?? 0) > 0

      const one = check
        .noteAddresses(rawOutput, 'page')
        .then(() => check.suspicious(textsOf(rawOutput), known))
        .then((found) => {
          // What the detector found is already on the call.
          if (found && !known) warn({ ...update, outsideSignals: ['model_check'] })
        })
        .catch(() => undefined)
        .finally(() => waiting.delete(one))

      waiting.add(one)
    },
    /** Before the turn is saved, so its last page can still carry the warning. */
    async settled() {
      await Promise.all(waiting)
    },
  }
}
