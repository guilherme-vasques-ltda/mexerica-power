// The Mexerica frames of an agent stream, read in one call from the panel: turn guards, a tool
// asking the person something (MEP-900), and the reply each turn wrote, noted for the conversation
// whose tab follows the stream, so its round finds it (MEP-1305). True when the frame was
// Mexerica's alone.
import { AGENT_TURN_COMPLETE_EVENT } from '../../components/agent/panel/model'
import { handleMcpElicitationFrame } from '../mcp-extras/elicitationEvents'
import { handleTurnGuardFrame } from '../turn-guards/turnGuards'

import { noteTurnReply } from './checkpoints/replyKeys'

import type { Tab } from '../../components/agent/panel/model'

type Tabs = { tabsRef: { current: Pick<Tab, 'streamId' | 'sessionId' | 'readOnly'>[] } }

export function handleMexericaFrame(
  ctx: Tabs,
  streamId: string,
  sse: Record<string, unknown>,
): boolean {
  if (sse.type === AGENT_TURN_COMPLETE_EVENT) {
    const tab = ctx.tabsRef.current.find((item) => item.streamId === streamId)

    if (tab && !tab.readOnly) noteTurnReply(tab.sessionId, sse.turnKey, streamId)
  }

  return handleTurnGuardFrame(streamId, sse) || handleMcpElicitationFrame(sse)
}
