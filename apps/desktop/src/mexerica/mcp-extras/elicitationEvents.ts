export const MCP_ELICITATION_FRAME = 'mcp-elicitation-state'

type Listener = (event: { teamId?: string; sessionId?: string; state?: string }) => void

const listeners = new Set<Listener>()

export function handleMcpElicitationFrame(sse: Record<string, unknown>): boolean {
  if (sse.type !== MCP_ELICITATION_FRAME) return false
  const payload = {
    teamId: typeof sse.teamId === 'string' ? sse.teamId : undefined,
    sessionId: typeof sse.sessionId === 'string' ? sse.sessionId : undefined,
    state: typeof sse.state === 'string' ? sse.state : undefined,
  }

  for (const listener of listeners) listener(payload)

  return true
}

export function subscribeMcpElicitationEvents(listener: Listener): () => void {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}
