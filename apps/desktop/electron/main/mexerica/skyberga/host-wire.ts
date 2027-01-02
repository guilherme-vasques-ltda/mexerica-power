// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 339] -- One place checks what crosses from the panel. */
import { isVoiceState } from '../../../../../../packages/skyberga/src/voice-state.ts'
import { isQuickErrorCode, isVoiceErrorCode } from '../../../../../../packages/skyberga/src/v1.5.ts'
import { fields } from './settings-wire.ts'
import { isSeenNotice } from './seen/notice-wire.ts'
import { isWatchFrame, isWatchRequest } from '../../../../../../packages/skyberga/src/watch.ts'
import {
  GOAL_ACTIONS,
  GOAL_OUTCOMES,
  HALTS,
  LIVE_NOW,
  NUMBER_STATES,
  POINT_PROBLEMS,
  WORK_KINDS,
  isBarDestination,
  isReceiptId,
  isShownMessage,
} from '../../../../../../packages/skyberga/src/bar.ts'

import type { BarMove, BarProof, BarUpdate } from '../../../../../../packages/skyberga/src/bar.ts'
import type { QuickNotice } from './quick-runner-types.ts'
import type { VoiceErrorCode } from '../../../../../../packages/skyberga/src/quick.ts'

export const HOST_IPC = 'skyberga:v2:host'
export const INK_STATE_IPC = 'skyberga:v2:ink-state'
export const BAR_IPC = 'skyberga:v2:bar'
/** Main nudges the app's window with it, which then asks what the menu bar or the shortcut wants. */
export const ASKED_IPC = 'skyberga:v2:asked'
export type Asked = 'open' | 'settings'
export const isAsked = (v: unknown): v is Asked => v === 'open' || v === 'settings'
export const AVAILABILITY_IPC = 'skyberga:v2:availability'
export const CHAT_IPC = 'skyberga:v2:chat'
export const OPENING_IPC = 'skyberga:v2:opening'
export const REPLY_IPC = 'skyberga:v2:reply'

export const REPLY_MAX = 32_768
/** The answer to the last thing asked in the panel. */
export type PanelReply = {
  id: string
  status: 'working' | 'done' | 'failed'
  /** The latest thing said; empty while there is nothing yet. */
  text: string
  /** How many requests wait for this one to end. */
  waiting: number
}
export const isPanelReply = (v: unknown): v is PanelReply =>
  fields(v, ['id', 'status', 'text', 'waiting']) &&
  uuid(v.id) &&
  (v.status === 'working' || v.status === 'done' || v.status === 'failed') &&
  typeof v.text === 'string' &&
  v.text.length <= REPLY_MAX &&
  typeof v.waiting === 'number' &&
  Number.isSafeInteger(v.waiting) &&
  v.waiting >= 0

const AVAILABILITY = [
  'ready',
  'offline',
  'busy',
  'off',
  'not_offered',
  'not_seen',
  'unreachable',
  'failed',
  // Only the preload says this one: main did not answer at all.
  'bridge',
] as const

/** Whether Skyberga can open in this conversation, or the one thing in the way. */
export type Availability = (typeof AVAILABILITY)[number]
export const isAvailability = (v: unknown): v is Availability => AVAILABILITY.some((s) => s === v)
/** Skyberga's own conversation, or the one thing in the way. */
export type OpenedChat = { conversationId: string } | { refused: Exclude<Availability, 'ready'> }
export const isOpenedChat = (v: unknown): v is OpenedChat =>
  (fields(v, ['conversationId']) &&
    typeof v.conversationId === 'string' &&
    v.conversationId.length > 0) ||
  (fields(v, ['refused']) && isAvailability(v.refused) && v.refused !== 'ready')
export type PanelRequest =
  | BarProof
  | import('../../../../../../packages/skyberga/src/watch.ts').WatchRequest
  /** `about`: the question in view when the person began to write, which a yes is for. */
  | { type: 'send'; text: string; about?: string }
  | { type: 'bar'; move: BarMove }
  | { type: 'point'; act: 'start' | 'fix' | 'seen' }
  | { type: 'numbers'; act: 'show' | 'hide' | 'next' | 'previous' | 'type' }
  | { type: 'settings'; part: 'jev' | 'protectedApps' | 'live' | 'quick' | 'saved' }
  | {
      type:
        | 'startVoice'
        | 'stopVoice'
        | 'cancelVoice'
        | 'takeFocus'
        | 'releaseFocus'
        | 'close'
        | 'context'
        | 'clearInk'
        | 'barState'
        | 'carryOn'
        | 'show'
    }
const line = (v: unknown) => v === null || (typeof v === 'string' && v.length <= 500)
const positive = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0
const uuid = (v: unknown) => typeof v === 'string' && /^[a-f0-9-]{36}$/.test(v)

export const isBarQuestion = (v: unknown) =>
  v === null ||
  isSeenNotice(v) ||
  ((fields(v, ['id', 'check', 'kind', 'what', 'to']) ||
    (fields(v, ['id', 'check', 'kind', 'what', 'to', 'message']) &&
      ((v.kind === 'send' && v.message === null) ||
        (v.kind !== 'pay' && isShownMessage(v.message))))) &&
    uuid(v.id) &&
    uuid(v.check) &&
    (v.kind === 'send' || v.kind === 'delete' || v.kind === 'pay' || v.kind === 'approve') &&
    WORK_KINDS.some((kind) => v.what === kind) &&
    (v.to === null || isBarDestination(v.to)))

const job = (v: unknown) =>
  v === null ||
  (fields(v, ['over', 'goals', 'yours', 'receiptId', 'half'], false) &&
    (!Object.hasOwn(v, 'half') || v.half === true) &&
    typeof v.over === 'boolean' &&
    typeof v.yours === 'boolean' &&
    (!Object.hasOwn(v, 'receiptId') || isReceiptId(v.receiptId)) &&
    Array.isArray(v.goals) &&
    v.goals.length <= 20 &&
    Array.from(v.goals as unknown[]).every(
      (goal) =>
        fields(goal, ['action', 'outcome']) &&
        GOAL_ACTIONS.some((action) => action === goal.action) &&
        GOAL_OUTCOMES.some((outcome) => outcome === goal.outcome),
    ))

const isPointHelp = (v: unknown) =>
  fields(v, ['problem', 'lesson']) &&
  typeof v.lesson === 'boolean' &&
  (v.problem === null || POINT_PROBLEMS.some((problem) => problem === v.problem))

const count = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
const isBarSaved = (v: unknown) =>
  (fields(v, ['name', 'at', 'total', 'step', 'state']) ||
    (fields(v, ['name', 'at', 'total', 'step', 'state', 'help']) && v.help === true) ||
    (fields(v, ['name', 'at', 'total', 'step', 'state', 'yours']) &&
      (v.yours === 'type' || v.yours === 'leave'))) &&
  typeof v.name === 'string' &&
  v.name.length <= 60 &&
  typeof v.step === 'string' &&
  line(v.step) &&
  count(v.at) &&
  count(v.total) &&
  (v.state === 'running' || v.state === 'done' || v.state === 'stopped')

export function isBarUpdate(v: unknown): v is BarUpdate {
  if (typeof v !== 'object' || v === null) return false
  const { point, saved, numbers, watch, voice, ...state } = v as Record<string, unknown>

  return (
    (!('point' in v) || isPointHelp(point)) &&
    (!('saved' in v) || isBarSaved(saved)) &&
    (!('numbers' in v) || numbers === null || isBarNumbers(numbers)) &&
    (!('watch' in v) || isWatchFrame(watch)) &&
    (!('voice' in v) || isVoiceState(voice)) &&
    isBarState(state)
  )
}

const numberOrNone = (v: unknown) =>
  v === undefined || (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= 10_000)
const words = (v: unknown) => v === undefined || (typeof v === 'string' && v.length <= 1000)
const isBarNumbers = (v: unknown) =>
  fields(v, ['state', 'from', 'to', 'total', 'asked', 'label', 'said'], false) &&
  NUMBER_STATES.some((state) => state === v.state) &&
  [v.from, v.to, v.total, v.asked].every(numberOrNone) &&
  words(v.label) &&
  words(v.said)

const isBarState = (v: unknown): v is BarUpdate =>
  fields(v, ['step', 'needs', 'hold', 'missed', 'job', 'ending', 'halt', 'live', 'hearsStop']) &&
  typeof v.hearsStop === 'boolean' &&
  (v.live === null || LIVE_NOW.some((live) => live === v.live)) &&
  job(v.job) &&
  isBarQuestion(v.ending) &&
  HALTS.some((halt) => halt === v.halt) &&
  line(v.step) &&
  line(v.needs) &&
  typeof v.hold === 'boolean' &&
  typeof v.missed === 'boolean'

export type VoiceUpdate =
  | { type: 'phase'; phase: 'idle' | 'recording' | 'transcribing' }
  /** `send`: the person let go and it was heard to the end, so main acts on it or sends it. */
  | { type: 'transcript'; text: string; send?: true }
/** A spoken request that was not sent. `request_unsure` may be missing its last words. */
type RequestNotice =
  | 'request_missed'
  | 'request_too_long'
  | 'request_unsure'
  /** A yes said out loud that does not count: the question is still open. */
  | 'yes_unconfirmed'
const isRequestNotice = (v: unknown): v is RequestNotice =>
  v === 'request_missed' ||
  v === 'request_too_long' ||
  v === 'request_unsure' ||
  v === 'yes_unconfirmed'

/** What main says of the voice on this Mac. Only main sends these, and only to the panel. */
export type PanelVoiceUpdate =
  | VoiceUpdate
  /** How loud the person is, from 0 to 1, only while it is their turn. */
  | { type: 'level'; level: number }
  /** What was said while pointing: the text of the question about it. */
  | { type: 'question'; text: string }
  /** Whether the microphone is open, waiting for the wake word. */
  | { type: 'wake'; on: boolean }
  /** The wake word was heard, so the notice of the last request is over. */
  | { type: 'heard' }
  | { type: 'notice'; code: VoiceErrorCode | QuickNotice | RequestNotice }
export type InkUpdate = { type: 'inkState'; visible: boolean }
export const isInkUpdate = (v: unknown): v is InkUpdate =>
  fields(v, ['type', 'visible']) && v.type === 'inkState' && typeof v.visible === 'boolean'
export type HostEvent = {
  conversationId: string
  teamId: string
  sessionId: string
  request: PanelRequest
}

const text = (v: unknown) => typeof v === 'string' && v.length <= 32768 && Boolean(v.trim())

export function isPanelRequest(v: unknown): v is PanelRequest {
  return (
    isWatchRequest(v) ||
    (fields(v, ['type', 'id']) &&
      (v.type === 'holdYes' || v.type === 'holdCancel' || v.type === 'holdHidden') &&
      uuid(v.id)) ||
    (fields(v, ['type', 'id', 'check', 'x', 'y']) &&
      v.type === 'holdShown' &&
      uuid(v.id) &&
      uuid(v.check) &&
      positive(v.x) &&
      positive(v.y)) ||
    (fields(v, ['type', 'text']) && v.type === 'send' && text(v.text)) ||
    (fields(v, ['type', 'text', 'about']) && v.type === 'send' && text(v.text) && uuid(v.about)) ||
    (fields(v, ['type', 'move']) &&
      v.type === 'bar' &&
      ['start', 'move', 'end', 'home'].some((move) => move === v.move)) ||
    (fields(v, ['type', 'act']) &&
      v.type === 'point' &&
      ['start', 'fix', 'seen'].some((act) => act === v.act)) ||
    (fields(v, ['type', 'act']) &&
      v.type === 'numbers' &&
      ['show', 'hide', 'next', 'previous', 'type'].some((act) => act === v.act)) ||
    (fields(v, ['type', 'part']) &&
      v.type === 'settings' &&
      (v.part === 'jev' ||
        v.part === 'protectedApps' ||
        v.part === 'live' ||
        v.part === 'quick' ||
        v.part === 'saved')) ||
    (fields(v, ['type']) &&
      [
        'startVoice',
        'stopVoice',
        'cancelVoice',
        'takeFocus',
        'releaseFocus',
        'close',
        'context',
        'clearInk',
        'barState',
        'carryOn',
        'show',
      ].some((t) => t === v.type))
  )
}
export function isVoiceUpdate(v: unknown): v is VoiceUpdate {
  return (
    (fields(v, ['type', 'text']) && v.type === 'transcript' && text(v.text)) ||
    (fields(v, ['type', 'text', 'send']) &&
      v.type === 'transcript' &&
      text(v.text) &&
      v.send === true) ||
    (fields(v, ['type', 'phase']) &&
      v.type === 'phase' &&
      (v.phase === 'idle' || v.phase === 'recording' || v.phase === 'transcribing'))
  )
}
export const isQuickRunError = (v: unknown): v is QuickNotice =>
  isQuickErrorCode(v) ||
  v === 'computer_screen_locked' ||
  v === 'quick_find_term_not_written' ||
  v === 'quick_not_repeated' ||
  v === 'quick_point_first' ||
  v === 'quick_undone' ||
  v === 'quick_undo_none' ||
  v === 'quick_undo_changed' ||
  v === 'quick_undo_unsure' ||
  v === 'quick_setting_undone' ||
  v === 'quick_setting_unsure' ||
  v === 'quick_setting_denied' ||
  v === 'quick_setting_asks' ||
  v === 'quick_setting_for_now' ||
  v === 'quick_setting_changed'

export function isPanelVoiceUpdate(v: unknown): v is PanelVoiceUpdate {
  return (
    isVoiceUpdate(v) ||
    (fields(v, ['type', 'level']) &&
      v.type === 'level' &&
      typeof v.level === 'number' &&
      v.level >= 0 &&
      v.level <= 1) ||
    (fields(v, ['type', 'text']) && v.type === 'question' && text(v.text)) ||
    (fields(v, ['type', 'on']) && v.type === 'wake' && typeof v.on === 'boolean') ||
    (fields(v, ['type']) && v.type === 'heard') ||
    (fields(v, ['type', 'code']) &&
      v.type === 'notice' &&
      (isVoiceErrorCode(v.code) || isQuickRunError(v.code) || isRequestNotice(v.code)))
  )
}
export function isHostEvent(v: unknown): v is HostEvent {
  return (
    fields(v, ['conversationId', 'teamId', 'sessionId', 'request']) &&
    text(v.conversationId) &&
    text(v.teamId) &&
    text(v.sessionId) &&
    isPanelRequest(v.request)
  )
}
