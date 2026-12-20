// The Mexerica frames of an agent stream, read in one call from the panel: turn guards, a tool
// asking the person something (MEP-900), and the reply each turn wrote, so its round finds it
// (MEP-1305). True when the frame was Mexerica's alone.
import { AGENT_TURN_COMPLETE_EVENT } from '../../components/agent/panel/model'
import { handleMcpElicitationFrame } from '../mcp-extras/elicitationEvents'
import { handleTurnGuardFrame } from '../turn-guards/turnGuards'

import { rememberTurnReply } from './checkpoints/replyKeys'

export function handleMexericaFrame(streamId: string, sse: Record<string, unknown>): boolean {
  if (sse.type === AGENT_TURN_COMPLETE_EVENT) rememberTurnReply(sse.turnKey, streamId)

  return handleTurnGuardFrame(streamId, sse) || handleMcpElicitationFrame(sse)
}
