// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Contract 1.5 extends 1.4 additively with screen annotations (`ink`) and Live `draw`.
// All 1.1–1.4 types and validators remain closed and unchanged.
import { canCapture, hasExecutionGrant, isSkybergaGrant, type ExecutionMode } from './actions.ts'
import { isLiveCredentialSource, isLiveProvider, isLiveSnapshot } from './live.ts'
import { LIVE_TOOLS, type LiveTool } from './live-tools.ts'
import { bool, id, literal, record, scope, type Infer } from './schema.ts'
import { INK_ERRORS, isInkErrorCode, type InkErrorCode } from './ink.ts'
import {
  QUICK_ERRORS,
  VERIFY_ERRORS,
  VOICE_ERRORS,
  isQuickErrorCode,
  isVerifyErrorCode,
  isVoiceErrorCode,
  type QuickErrorCode,
  type VerifyErrorCode,
  type VoiceErrorCode,
} from './quick.ts'
import { isErrorCode, type SkybergaErrorCode } from './v1.4.ts'

export * from './v1.4.ts'
export { consistentEvidence } from './evidence.ts'
export * from './ink.ts'
export * from './quick.ts'
export * from './live-caption.ts'

export const SKYBERGA_CONTRACT_VERSION = '1.5'

export const LIVE_TOOLS_V15 = Object.freeze([...LIVE_TOOLS, 'draw'] as const)
export const isLiveToolV15 = literal(...LIVE_TOOLS_V15)
export type LiveToolV15 = Infer<typeof isLiveToolV15>

export const isLiveToolRequestV15 = record({
  ...scope,
  provider: isLiveProvider,
  credentialSource: isLiveCredentialSource,
  requestId: id,
  tool: isLiveToolV15,
  inputRef: id,
})
export type LiveToolRequestV15 = Infer<typeof isLiveToolRequestV15>

const toolFactsV15 = record({
  currentGrant: isSkybergaGrant,
  streamGrant: isSkybergaGrant,
  allowAct: bool,
  capture: canCapture,
  consent: literal(true),
})

export type LiveToolRouteV15 = { via: 'session-controller' } & (
  | {
      policy: 'read_only'
      request: LiveToolRequestV15 & { tool: Exclude<LiveToolV15, ExecutionMode> }
    }
  | { policy: 'approval_required'; request: LiveToolRequestV15 & { tool: ExecutionMode } }
)

export type SkybergaErrorCodeV15 =
  SkybergaErrorCode | InkErrorCode | QuickErrorCode | VoiceErrorCode | VerifyErrorCode
export const isErrorCodeV15 = (value: unknown): value is SkybergaErrorCodeV15 =>
  isErrorCode(value) ||
  isInkErrorCode(value) ||
  isQuickErrorCode(value) ||
  isVoiceErrorCode(value) ||
  isVerifyErrorCode(value)
export const SKYBERGA_INK_ERRORS = INK_ERRORS
export const SKYBERGA_QUICK_ERRORS = QUICK_ERRORS
export const SKYBERGA_VOICE_ERRORS = VOICE_ERRORS
export const SKYBERGA_VERIFY_ERRORS = VERIFY_ERRORS

/** Compares major.minor contract versions; returns true only when advertised >= required. */
export function supportsContractVersion(advertised: unknown, required = '1.5'): boolean {
  if (typeof advertised !== 'string') return false
  const parse = (v: string) => {
    const match = /^(\d+)\.(\d+)$/.exec(v)

    return match ? [Number(match[1]), Number(match[2])] : null
  }
  const left = parse(advertised)
  const right = parse(required)

  if (!left || !right) return false

  return left[0]! > right[0]! || (left[0]! === right[0]! && left[1]! >= right[1]!)
}

/** Routes Live tools for contract 1.5, including visual-only `draw` without changing 1.4 routing. */
export function routeLiveToolV15(
  snapshot: unknown,
  request: unknown,
  facts: unknown,
  negotiatedVersion: string = SKYBERGA_CONTRACT_VERSION,
): LiveToolRouteV15 | null {
  if (
    !isLiveSnapshot(snapshot) ||
    !snapshot.broadcast.active ||
    !isLiveToolRequestV15(request) ||
    !toolFactsV15(facts)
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

  if (tool === 'draw') {
    if (!supportsContractVersion(negotiatedVersion, '1.5')) return null
    return { via: 'session-controller', policy: 'read_only', request: { ...request, tool } }
  }
  if (tool === 'show' || tool === 'find' || tool === 'check') {
    return { via: 'session-controller', policy: 'read_only', request: { ...request, tool } }
  }
  const execTool: Exclude<LiveTool, 'show' | 'find' | 'check'> = tool

  if (execTool !== current.mode || !hasExecutionGrant(current, bound, allowAct)) return null

  return {
    via: 'session-controller',
    policy: 'approval_required',
    request: { ...request, tool: execTool },
  }
}
