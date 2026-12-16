import { isErrorCode } from './actions.ts'
import { isJevSource, isDecisionConfig } from './decision.ts'
import { createSessionGuards, SKYBERGA_IPC } from './session.ts'
import {
  SKYBERGA_POINT_IPC,
  type PointPinCommand,
  type PointReplyCommand,
  type PointReplyResult,
} from './point.ts'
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
export interface SkybergaIpc {
  [SKYBERGA_IPC.getSnapshot]: () => Promise<SessionSnapshot | null>
  [SKYBERGA_IPC.command]: (command: SessionCommand) => Promise<CommandReply>
  [SKYBERGA_IPC.snapshot]: (snapshot: SessionSnapshot) => void
}
export interface SkybergaBridge {
  getSnapshot: SkybergaIpc[typeof SKYBERGA_IPC.getSnapshot]
  command: SkybergaIpc[typeof SKYBERGA_IPC.command]
  onSnapshot(listener: SkybergaIpc[typeof SKYBERGA_IPC.snapshot]): () => void
}

export interface SkybergaPointIpc {
  [SKYBERGA_POINT_IPC.pins]: (command: PointPinCommand) => Promise<PointPinResult>
  [SKYBERGA_POINT_IPC.reply]: (command: PointReplyCommand) => Promise<PointReplyResult>
}
export interface SkybergaPointBridge {
  pins: SkybergaPointIpc[typeof SKYBERGA_POINT_IPC.pins]
  reply: SkybergaPointIpc[typeof SKYBERGA_POINT_IPC.reply]
}
