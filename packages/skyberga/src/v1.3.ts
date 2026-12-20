import { isErrorCode, isErrorForSource, isJevSource, isDecisionConfig } from './providers.ts'
import { createActionResultGuards } from './actions.ts'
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
export * from './providers.ts'

export { isErrorCode, type SkybergaErrorCode } from './providers.ts'
export const { isActionResult, isActionResultFor } = createActionResultGuards(isErrorCode)
export type ActionResult = Infer<typeof isActionResult>
export const SKYBERGA_CONTRACT_VERSION = '1.3'
export const SKYBERGA_VERSION = 2
export const DEFAULT_MODE = 'show'

export const {
  isSessionCommand,
  isSessionSnapshot,
  confirmsCurrentCrop,
  isCommandReply,
  isPointPinResult,
  checkPointPaste,
} = createSessionGuards(isJevSource, isDecisionConfig, isErrorCode, isErrorForSource)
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
