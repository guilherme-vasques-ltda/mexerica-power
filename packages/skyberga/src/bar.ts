// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What the desktop's main process and the bar at the top of the screen tell each other.

/** What the bar says of the work. Translated, and never a password or typed text. */
export type Activity = {
  step: string | null
  /** What only the person can do, in one line. */
  needs: string | null
  /** The step goes on until someone says stop, as in scrolling. */
  hold: boolean
  /** A request nobody answered in time. Its step was not done, and the person has to ask again. */
  missed: boolean
}
export type BarMove = 'start' | 'move' | 'end' | 'home'
/** What the page draws around: the camera, and whether the bar hangs from the top edge. */
export type BarFrame = { notch: { width: number; height: number } | null; home: boolean }
export const WORK_KINDS = ['form', 'message', 'note', 'file', 'other'] as const
export const isBarDestination = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.trim().length > 0 &&
  Array.from(value).length <= 60 &&
  !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value)
export type BarEnding = {
  id: string
  check: string
  seconds: number
  endsAt: number
  kind: 'send' | 'delete'
  what: (typeof WORK_KINDS)[number]
  count: number
  to: string | null
}
export type BarProof =
  | { type: 'holdShown'; id: string; check: string; x: number; y: number }
  | { type: 'holdCancel' | 'holdHidden'; id: string }
/** Whether what works outside the session, such as a batch in Chrome, stopped with the pause. */
export const HALTS = ['running', 'stopping', 'stopped', 'unconfirmed'] as const
export type Halt = (typeof HALTS)[number]
export type BarUpdate = Activity & BarFrame & { ending: BarEnding | null; halt: Halt }
