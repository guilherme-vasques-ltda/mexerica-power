// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What the desktop's main process and the bar at the top of the screen tell each other.
import type { VoiceState } from './voice-state.ts'

export const GOAL_ACTIONS = ['send', 'message', 'submit', 'delete', 'save', 'note', 'file'] as const
export const GOAL_OUTCOMES = [
  'waiting',
  'sent',
  'saved',
  'answered',
  'uncertain',
  'skipped',
  'cancelled',
  'noNotice',
] as const
/** One thing the request sends, saves or deletes, and what the record of the work knows of it. */
export type BarGoal = {
  /** `type` never crosses the wire as a goal: the bar adds it for `BarJob.half`. */
  action: (typeof GOAL_ACTIONS)[number] | 'type'
  outcome: (typeof GOAL_OUTCOMES)[number]
}
/** The request in several steps, from its own record and not from what the Bot said of it. */
export type BarJob = {
  over: boolean
  goals: BarGoal[]
  receiptId?: string
  /** It ended at a password, the Vault, a payment or a protected app: that part is the person's. */
  yours: boolean
  /** A field was cut while being typed: it may hold only part of its text. */
  half?: true
}
export const isReceiptId = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(value)
/** What the bar says of the work. Translated, and never a password or typed text. */
export type Activity = {
  step: string | null
  /** What only the person can do, in one line. */
  needs: string | null
  /** The step goes on until someone says stop, as in scrolling. */
  hold: boolean
  /** A request nobody answered in time. Its step was not done, and the person has to ask again. */
  missed: boolean
  job: BarJob | null
}
/** Something Skyberga is still in the middle of, which a pause holds until the person says so. */
export const workInCourse = ({ step, job }: Pick<Activity, 'step' | 'job'>) =>
  step !== null || job?.over === false
export type BarMove = 'start' | 'move' | 'end' | 'home'
export const WORK_KINDS = ['form', 'message', 'note', 'file', 'other'] as const
export const isBarDestination = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.trim().length > 0 &&
  Array.from(value).length <= 60 &&
  !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value)
export type BarEnding = {
  id: string
  check: string
  /** `approve`: a control that answers for the person. `to` is its name on the screen. */
  kind: 'send' | 'delete' | 'pay' | 'approve' | (typeof SEEN_KINDS)[number]
  what: (typeof WORK_KINDS)[number]
  to: string | null
  /**
   * The message about to go, as its field has it now. Null when it holds a password or a code, which
   * is never shown. Left out when it was not read. It stays on this computer. For `approve` and
   * `delete`, the words of the question that the button answers.
   */
  message?: string | null
  /** What goes with the message and is not in its field, such as a photo, as the window names it. */
  files?: string[]
  /** For `picture`: the service that gets it. */
  service?: string
  /** For `press` and `point`: what is around the place, which is in the middle. */
  crop?: string
}
/** About a place with no name: its picture goes to the AI, or it is pressed. */
export const SEEN_KINDS = ['picture', 'press', 'point'] as const
/** A small JPEG, made on this computer. */
export const isBarCrop = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length <= 400_000 &&
  /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/u.test(value)
/** More than anyone reads in the bar: a longer one is not shown in part. */
export const MESSAGE_MAX = 20_000
/** What could make a message look like another one: marks that turn the text or cannot be seen. */
const HIDDEN = /[^\P{Cc}\n]|[\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/u
export const isShownMessage = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length <= MESSAGE_MAX &&
  value.trim().length > 0 &&
  !HIDDEN.test(value)
/** More than this is not read at a glance, and it is never shown in part. */
const FILES_MAX = 200
export const areShownFiles = (value: unknown): value is string[] =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.every((name) => isShownMessage(name) && !name.includes('\n')) &&
  value.join(', ').length <= FILES_MAX
export type BarProof =
  | { type: 'holdShown'; id: string; check: string; x: number; y: number }
  | { type: 'holdYes' | 'holdCancel' | 'holdHidden'; id: string }
/** Whether what works outside the session, such as a batch in Chrome, stopped with the pause. */
export const HALTS = ['running', 'stopping', 'stopped', 'unconfirmed'] as const
export type Halt = (typeof HALTS)[number]
/** What Live is doing, for the icon: `needs` when it stopped and waits for the person. */
export const LIVE_NOW = ['listening', 'speaking', 'needs'] as const
export type LiveNow = (typeof LIVE_NOW)[number]
/** Why nothing was taken from where the person pointed. Each one has its own way out in the bar. */
export const POINT_PROBLEMS = [
  'accessibility',
  'screen',
  'password',
  'own_app',
  'protected',
  'failed',
] as const
export type PointProblem = (typeof POINT_PROBLEMS)[number]
/** `lesson`: the short example of how to point, shown once. */
export type PointHelp = {
  problem: PointProblem | null
  lesson: boolean
  /** A message was left to the person: macOS does not let the app see what goes with it. */
  unseen?: true
}
/** The numbers on the window in front. `null`: they can be asked for. */
export const NUMBER_STATES = [
  'showing',
  'changed',
  'renewed',
  'missing',
  'clicking',
  'clicked',
  /** Asked while the app was reconnecting, and it did not come back in time. */
  'lost',
] as const
export type BarNumbers = {
  state: (typeof NUMBER_STATES)[number]
  /** The first and last number on screen, and how many there are. */
  from?: number
  to?: number
  total?: number
  /** The number said, and the name of its control. */
  asked?: number
  label?: string
  /** The words that asked for it. */
  said?: string
}
/** A saved request being done again. `step` is translated, and never holds the text it types. */
export type BarSaved = {
  name: string
  /** The step it is at, from 0. */
  at: number
  total: number
  step: string
  state: 'running' | 'done' | 'stopped'
  /** The AI is looking for the control named in `step`, or it found one of them. */
  help?: true
  /** The person types a password. `leave`: the cursor has to leave the field first. */
  yours?: 'type' | 'leave'
}
export type BarUpdate = Activity & {
  ending: BarEnding | null
  halt: Halt
  live: LiveNow | null
  /** "Stop" said alone pauses right now, with the microphone of this Mac already open. */
  hearsStop: boolean
  /** The one state every screen shows. */
  voice?: VoiceState
  point?: PointHelp
  saved?: BarSaved
  /** Absent where numbers are not offered. */
  numbers?: BarNumbers | null
  watch?: import('./watch.ts').WatchFrame
}
