import { canCapture, hasExecutionGrant, isSkybergaGrant, type ExecutionMode } from './actions.ts'
import { isLiveCredentialSource, isLiveProvider, isLiveSnapshot } from './live.ts'
import { bool, id, literal, record, scope, type Infer } from './schema.ts'

export const LIVE_TOOLS = Object.freeze(['show', 'background', 'act', 'find', 'check'] as const)
export const isLiveTool = literal(...LIVE_TOOLS)
export type LiveTool = Infer<typeof isLiveTool>

// Main binds the model call to its originating stream. inputRef identifies private,
// single-use arguments. No renderer IPC accepts a LiveToolRequest or grants authority.
export const isLiveToolRequest = record({
  ...scope,
  provider: isLiveProvider,
  credentialSource: isLiveCredentialSource,
  requestId: id,
  tool: isLiveTool,
  inputRef: id,
})
export type LiveToolRequest = Infer<typeof isLiveToolRequest>

const toolFacts = record({
  currentGrant: isSkybergaGrant,
  streamGrant: isSkybergaGrant,
  allowAct: bool,
  capture: canCapture,
  consent: literal(true),
})
export type LiveToolFacts = Infer<typeof toolFacts>
export type LiveToolRoute = { via: 'session-controller' } & (
  | { policy: 'read_only'; request: LiveToolRequest & { tool: Exclude<LiveTool, ExecutionMode> } }
  | { policy: 'approval_required'; request: LiveToolRequest & { tool: ExecutionMode } }
)
export interface LiveToolBridge {
  submitToSessionController(route: LiveToolRoute): Promise<void>
}

// Main must recheck the grant and safety gate at dispatch. No route means no submission.
// A route only requests work. It never authorizes or confirms execution.
export function routeLiveTool(
  snapshot: unknown,
  request: unknown,
  facts: unknown,
): LiveToolRoute | null {
  if (
    !isLiveSnapshot(snapshot) ||
    !snapshot.broadcast.active ||
    !isLiveToolRequest(request) ||
    !toolFacts(facts)
  )
    return null
  const { currentGrant: current, streamGrant: bound, allowAct } = facts
  if (
    snapshot.config?.provider !== request.provider ||
    snapshot.config.credentialSource !== request.credentialSource ||
    snapshot.sessionId !== request.sessionId ||
    snapshot.generation !== request.generation ||
    current.sessionId !== request.sessionId ||
    current.generation !== request.generation ||
    current.userId !== bound.userId ||
    current.deviceId !== bound.deviceId ||
    current.conversationId !== bound.conversationId ||
    current.mode !== bound.mode ||
    current.sessionId !== bound.sessionId ||
    current.generation !== bound.generation
  )
    return null
  const { tool } = request
  if (tool === 'show' || tool === 'find' || tool === 'check')
    return { via: 'session-controller', policy: 'read_only', request: { ...request, tool } }
  if (tool !== current.mode || !hasExecutionGrant(current, bound, allowAct)) return null
  return { via: 'session-controller', policy: 'approval_required', request: { ...request, tool } }
}
