// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// One step of a longer job, as the Bot writes it: the same fields as a Live `act`, plus whether
// it sends or deletes for good.
import { readCall } from '../../skyberga/live/live-tools-schema.ts'

import { careOf } from './careful-labels.ts'

import type { EndingKind } from './hold.ts'
import type { LiveDirectStep } from './live-actions.ts'
import type { LiveStep } from '../../skyberga/live/live-tools-schema.ts'

export const MAX_WORK_STEPS = 20

const KINDS = ['form', 'message', 'note', 'file', 'other'] as const

export type WorkKind = (typeof KINDS)[number]
/** What a step that matters to the person does, and where, as the Bot says it: never proof. */
export type WorkMark = { ends: EndingKind | null; what: WorkKind; to: string | null }

type Selector = { role: string; redactedLabel: string }
export type WorkStep = (
  | { direct: LiveDirectStep; selector: null; step: null }
  | { direct: null; selector: Selector; step: LiveStep }
) & {
  /** It cannot be taken back, so the three seconds come first. */
  ends: EndingKind | null
  /** Who it goes to, as the Bot said it. Null when it did not say. */
  recipient: string | null
  /** The Bot itself said it sends, so it has to say to whom. */
  marked: boolean
  /** For the person to read. Null for a step on the way. */
  mark: WorkMark | null
  /** Scrolls on until the person pauses it or the page ends. */
  keepsGoing: boolean
}

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype

// Control, separator and bidirectional characters could make the bar say something else.
const unsafe = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u
const isPlace = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.trim().length > 0 &&
  Array.from(value).length <= 60 &&
  !unsafe.test(value)

function placeOf(direct: LiveDirectStep): string | null {
  if (direct.action === 'open_url') return new URL(direct.url).hostname
  const app = direct.action === 'open_app' || direct.action === 'switch_app' ? direct.app : null

  return isPlace(app) ? app : null
}

/** The button's own name counts too, so a step the Bot forgot to mark still waits. */
function endingOf(
  { direct, step, selector }: NonNullable<ReturnType<typeof readCall>>,
  said: unknown,
  before: WorkStep | undefined,
): EndingKind | null {
  if (said === 'send' || said === 'delete') return said
  // Where several lines fit, Return after the text sends it: a line break would be in the text.
  if (direct?.action === 'keys' && /(?:^|\+)(?:return|enter)$/i.test(direct.keys))
    return before?.step?.action === 'type_text' && before.selector?.role === 'AXTextArea'
      ? 'send'
      : null
  if (step?.action !== 'click') return null
  const care = careOf(selector.redactedLabel.normalize('NFKC').toLowerCase())

  if (care.denies || care.undoes) return null
  if (care.deletes) return 'delete'

  return care.sends ? 'send' : null
}

function readStep(
  value: unknown,
  place: string | null,
  before: WorkStep | undefined,
): WorkStep | null {
  if (!record(value)) return null
  const { ends: said, until_stopped: until, what, to, ...input } = value
  const call = readCall('act', input)

  if (
    !call ||
    (said !== undefined && said !== 'send' && said !== 'delete') ||
    (until !== undefined && typeof until !== 'boolean') ||
    (what !== undefined && !KINDS.some((kind) => kind === what)) ||
    (to !== undefined && !isPlace(to))
  )
    return null
  const { direct, step, selector } = call
  const keepsGoing = until === true

  if (keepsGoing && direct?.action !== 'window_scroll') return null
  const ends = endingOf(call, said, before)
  const recipient = to?.trim() ?? null
  const marked = said === 'send'
  const mark =
    ends || what
      ? { ends, what: (what as WorkKind | undefined) ?? 'other', to: recipient ?? place }
      : null

  if (direct)
    return { direct, selector: null, step: null, ends, recipient, marked, mark, keepsGoing }

  return step ? { direct: null, selector, step, ends, recipient, marked, mark, keepsGoing } : null
}

/** Null when any step is malformed: nothing runs from a list only half understood. */
export function readWorkSteps(value: unknown): WorkStep[] | null {
  if (!Array.isArray(value) || value.length > MAX_WORK_STEPS) return null
  const steps: WorkStep[] = []
  let place: string | null = null

  for (const item of value) {
    const step = readStep(item, place, steps.at(-1))

    if (!step) return null
    if (step.direct) place = placeOf(step.direct) ?? place
    steps.push(step)
  }

  return steps
}
