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

      if (!acpCall?.tool || !CLAUDE_WEB_TOOLS.has(acpCall.tool)) return
      if (status !== 'completed' || rawOutput === undefined || outsideSignals?.length) return
      const one = check
        .on()
        .then((on) => on && check.suspicious(textsOf(rawOutput)))
        .then((found) => {
          if (found) warn({ ...update, outsideSignals: ['model_check'] })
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
