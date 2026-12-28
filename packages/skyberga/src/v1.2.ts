import { isErrorCode } from './actions.ts'
import { isJevSource, isDecisionConfig } from './decision.ts'
import { createSessionGuards } from './session.ts'
import type { Infer } from './schema.ts'
export {
  SKYBERGA_IPC,
  isGuardEvent,
  type GuardEvent,
  type ApprovalResponse,
  type PointPasteCheck,
} from './session.ts'
export * from './point.ts'
export * from './actions.ts'
export * from './decision.ts'

export const SKYBERGA_CONTRACT_VERSION = '1.2'
export const SKYBERGA_VERSION = 2
export const DEFAULT_MODE = 'show'

export const {
  isSessionCommand,
  isSessionSnapshot,
  confirmsCurrentCrop,
  isCommandReply,
  isPointPinResult,
  checkPointPaste,
} = createSessionGuards(
  isJevSource,
  isDecisionConfig,
  isErrorCode,
  (source, error) =>
    (error !== 'byok_unavailable' || source === 'byok') &&
    ((error !== 'cloud_unavailable' && error !== 'budget_exhausted') || source === 'cloud'),
)
export type SessionCommand = Infer<typeof isSessionCommand>
export type SessionSnapshot = Infer<typeof isSessionSnapshot>
export type PointPinResult = Infer<typeof isPointPinResult>
export type CommandReply = Infer<typeof isCommandReply>
