import type { McpCallErrorClass, McpCallRecord, McpCallStatus } from './record'

export type McpCallSubject = Pick<McpCallRecord, 'teamId' | 'sessionId' | 'serverKind' | 'serverId'>

export type McpCallDeps = {
  record?: (input: unknown) => Promise<unknown>
  enabled?: boolean
}

const timedOut = (reason: unknown) =>
  reason instanceof Error && (reason.name === 'TimeoutError' || reason.name === 'AbortError')

/** An enumerated class for a failure raised by a tool; never the error's own text. */
export function failureClass(error: unknown): McpCallErrorClass {
  return timedOut(error) ? 'timeout' : 'internal'
}

export type Outcome = {
  status: McpCallStatus
  errorClass?: McpCallErrorClass
}
