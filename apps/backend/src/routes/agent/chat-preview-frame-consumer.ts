// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { consumePreviewMemoryActivity } from '@/lib/agent/memory-slots/preview-activity'
import { keepShownCard } from '@/mexerica/turn-cards/kept'

import { consumePreviewToolPresentation } from './chat-preview-tool-update'

import type { PreviewTurnMemory } from './chat-preview-memory'
import type { createPreviewRunState } from './chat-preview-run'
import type { createPreviewToolLog } from './chat-preview-tool-log'
import type { createPreviewAssistantPartAccumulator } from '@/lib/claude-code-preview/preview-transcript'

export function installPreviewFrameConsumer(
  state: ReturnType<typeof createPreviewRunState>,
  tools: ReturnType<typeof createPreviewToolLog>,
  memory: PreviewTurnMemory | null,
  order: ReturnType<typeof createPreviewAssistantPartAccumulator>,
): void {
  const keep = keepShownCard(tools, order)

  state.consumeFrames((frame) => {
    keep(frame)

    return (
      consumePreviewToolPresentation(state.emit, tools, frame) ||
      consumePreviewMemoryActivity(memory?.turnMemory.accumulator ?? null, frame)
    )
  })
}
