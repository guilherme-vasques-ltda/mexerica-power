// Existing relative imports stay on 1.1 until the controller, preload and HUD opt in together.
// In particular an older provider client treats every non-cloud source as TypeSafe.
import {
  SKYBERGA_IPC,
  SKYBERGA_POINT_IPC,
  type PointPinCommand,
  type PointReplyCommand,
  type PointReplyResult,
} from './v1.2.ts'
import * as current from './v1.2.ts'
import { literal, type Infer } from './schema.ts'

export * from './v1.2.ts'
export * as v12 from './v1.2.ts'
export * as v13 from './v1.3.ts'
export * as v14 from './v1.4.ts'
export * as v15 from './v1.5.ts'
export const SKYBERGA_CONTRACT_VERSION = '1.1'
export const isMode = literal('show', 'act')
export const isJevSource = literal('cloud', 'byok')
type Mode = Infer<typeof isMode>
type Source = Infer<typeof isJevSource>
export type DecisionConfig = Exclude<current.DecisionConfig, { source: 'openrouter' }>
export function isDecisionConfig(v: unknown): v is DecisionConfig {
  return current.isDecisionConfig(v) && isJevSource(v.source) && v.model === undefined
}
export type DecisionResult = current.DecisionResult & { source: Source }
export function isDecisionResult(v: unknown): v is DecisionResult {
  return current.isDecisionResult(v) && isJevSource(v.source) && v.model === undefined
}
export type SkybergaGrant = current.SkybergaGrant & { mode: Mode }
export function isSkybergaGrant(v: unknown): v is SkybergaGrant {
  return current.isSkybergaGrant(v) && isMode(v.mode)
}
export type ActionIntent = current.ActionIntent & { grant: SkybergaGrant }
export function isActionIntent(v: unknown): v is ActionIntent {
  return current.isActionIntent(v) && isMode(v.grant.mode)
}
export type SessionCommand =
  | Exclude<current.SessionCommand, { type: 'configureDecision' | 'setMode' }>
  | (Extract<current.SessionCommand, { type: 'setMode' }> & { mode: Mode })
  | (Extract<current.SessionCommand, { type: 'configureDecision' }> & { source: Source })
export function isSessionCommand(v: unknown): v is SessionCommand {
  return (
    current.isSessionCommand(v) &&
    (v.type !== 'setMode' || isMode(v.mode)) &&
    (v.type !== 'configureDecision' || isJevSource(v.source))
  )
}
export type SessionSnapshot = current.SessionSnapshot & {
  mode: Mode
  jevSource: Source
  decision: DecisionConfig
}
export function isSessionSnapshot(v: unknown): v is SessionSnapshot {
  return (
    current.isSessionSnapshot(v) &&
    isMode(v.mode) &&
    isDecisionConfig(v.decision) &&
    v.verified === undefined &&
    v.via === undefined &&
    v.observedSummary === undefined
  )
}
export type CommandReply =
  Exclude<current.CommandReply, { ok: true }> | { ok: true; snapshot: SessionSnapshot }
export function isCommandReply(v: unknown): v is CommandReply {
  return current.isCommandReply(v) && (!v.ok || isSessionSnapshot(v.snapshot))
}
export type PointPinResult =
  Exclude<current.PointPinResult, { ok: true }> | { ok: true; snapshot: SessionSnapshot }
export function isPointPinResult(v: unknown): v is PointPinResult {
  return current.isPointPinResult(v) && (!v.ok || isSessionSnapshot(v.snapshot))
}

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
