// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// One step of a longer job, as the Bot writes it: the same fields as a Live `act`, plus whether
// it sends or deletes for good.
import { readCall } from '../../skyberga/live/live-tools-schema.ts'
import { WORK_KINDS, isBarDestination } from '../../../../../../packages/skyberga/src/bar.ts'

import { endingOfDrop, endingOfLabel } from './label-ending.ts'
import { paysNow } from './pay-labels.ts'
import { readMoveFile } from './file-moves.ts'
import { menuPath } from './live-keys.ts'
import { savesWith } from './step-evidence.ts'
import { afterStep, hasDraft, isDraft, NO_DRAFTS } from './recipient.ts'

import type { EndingKind } from './hold.ts'
import type { Nth } from './numbered.ts'
import type { Drafts } from './recipient.ts'
import type { LiveDirectStep } from './live-actions.ts'
import type { Place } from './step-place.ts'
import type { LiveStep } from '../../skyberga/live/live-tools-schema.ts'

export const MAX_WORK_STEPS = 20

export type WorkKind = (typeof WORK_KINDS)[number]
/** What a step that matters to the person does, and where, as the Bot says it: never proof. */
export type WorkMark = { ends: EndingKind | null; what: WorkKind; to: string | null }

type Selector = { role: string; redactedLabel: string }
export type WorkStep = (
  | { direct: LiveDirectStep; selector: null; step: null }
  | { direct: null; selector: Selector; step: LiveStep }
) & {
  /** It cannot be taken back, so the person is asked first. */
  ends: EndingKind | null
  /** The step as the Bot wrote it. */
  said: Record<string, unknown>
  /** Who it goes to, as the Bot said it. Null when it did not say. */
  recipient: string | null
  /** The step is a send even without a draft, so the Bot has to say to whom. */
  marked: boolean
  /** For the person to read. Null for a step on the way. */
  mark: WorkMark | null
  /** In a saved request, the name of what it approves, without its count. */
  approves?: string
  /** In a saved request, a key that presses whatever has the cursor. */
  presses?: true
  /** The number the screen gave the control, and which of those with its name that is. */
  n?: number
  nth?: Nth
  saveAs?: string
  chooseDesktop?: true
  /** The step as it was asked, when `ends` was only supposed from a Return after a text. */
  asked?: WorkStep
  /** A Return that only searches or starts a new line. */
  stays?: true
  /** It types in, edits or commits a name being edited in Finder. */
  name?: true
  /** Scrolls on until the person pauses it or the page ends. */
  keepsGoing: boolean
}

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype

function placeOf(direct: LiveDirectStep): string | null {
  if (direct.action === 'open_url') return new URL(direct.url).hostname
  const app = direct.action === 'open_app' || direct.action === 'switch_app' ? direct.app : null

  return isBarDestination(app) ? app : null
}

/** The key that saves a document. */
export const saves = ({ direct, saveAs }: Pick<WorkStep, 'direct' | 'saveAs'>) =>
  !!saveAs || (direct?.action === 'keys' && savesWith(direct.keys))

export const returns = (direct: LiveDirectStep | null) =>
  direct?.action === 'keys' && /(?:^|\+)(?:return|enter)$/i.test(direct.keys)

export const editsDraft = ({ direct }: WorkStep) => direct?.action === 'keys' && !!direct.draft

/** Anything but typing may bring up another window of the same app, or change what this one shows. */
export const moves = ({ step }: WorkStep) => step?.action !== 'type_text'

export const opens = ({ direct }: WorkStep) =>
  direct?.action === 'open_app' || direct?.action === 'switch_app' || direct?.action === 'open_url'
/** It works on the disk: what is in front neither matters nor changes. */
export const offScreen = ({ direct }: WorkStep) => direct?.action === 'move_file'
/** It goes out to whatever is open. */
export const goesOut = ({ ends, direct, stays }: WorkStep) =>
  ends !== null || (!stays && returns(direct))

/** It only lands in the very window it was planned for. */
export const needsPlace = (step?: WorkStep) =>
  !!step && (!!step.chooseDesktop || goesOut(step) || editsDraft(step))

const MAIL_SEND = ['cmd+shift+d', 'shift+cmd+d']

export const MOVE_TO_TRASH = ['cmd+delete', 'cmd+backspace']
const EDIT_TEXT = [
  ...MOVE_TO_TRASH,
  'shift+delete',
  'shift+backspace',
  'cmd+forwarddelete',
  'shift+forwarddelete',
]

export const DRAFT_SHORTCUTS = [...MAIL_SEND, ...EDIT_TEXT]

export const unmarkedMailShortcut = ({ direct, said }: WorkStep) =>
  direct?.action === 'keys' && said.ends === undefined && MAIL_SEND.includes(direct.keys)

export function ordinaryShortcut(step: WorkStep, direct: LiveDirectStep): WorkStep {
  return {
    ...step,
    direct,
    selector: null,
    step: null,
    ends: null,
    marked: false,
    mark: step.mark && step.said.what ? { ...step.mark, ends: null } : null,
  }
}

/** A shortcut or a button's own name can also identify a step that must wait. */
function endingOf(
  { direct, step, selector }: NonNullable<ReturnType<typeof readCall>>,
  said: unknown,
): EndingKind | null {
  if (direct?.action === 'keys') {
    const parts = direct.keys.split('+')
    const key = parts.at(-1)
    const cmd = parts.includes('cmd')
    const shift = parts.includes('shift')

    if (returns(direct) && (cmd || parts.includes('ctrl'))) return 'send'
    if (MAIL_SEND.includes(direct.keys)) return 'send'
    if ((cmd || shift) && (key === 'delete' || key === 'backspace' || key === 'forwarddelete'))
      return 'delete'
  }
  if (said === 'send' || said === 'delete') return said
  const item = direct?.action === 'menu' ? menuPath(direct.menu).at(-1) : undefined

  if (item) return endingOfLabel(item, 'AXMenuItem')
  if (step?.action !== 'click') return null
  if (step.args.to) return endingOfDrop(step.args.to.redactedLabel)

  return endingOfLabel(selector.redactedLabel, selector.role)
}

export function shortcutAt(step: WorkStep, bind: () => Place | null): WorkStep {
  const { direct, said, mark } = step

  if (
    !step.ends &&
    step.recipient &&
    (mark?.what === 'file' || mark?.what === 'note') &&
    ((direct?.action === 'keys' && /^(?:return|enter)$/u.test(direct.keys)) ||
      (step.step?.action === 'click' &&
        step.selector?.role === 'AXButton' &&
        /^(?:save|salvar|guardar|enregistrer|salva|speichern)$/iu.test(
          step.selector.redactedLabel,
        ))) &&
    bind()?.window.bundleId === 'com.apple.TextEdit'
  )
    return { ...step, saveAs: step.recipient }
  if (
    direct?.action !== 'keys' ||
    said.ends !== undefined ||
    !DRAFT_SHORTCUTS.includes(direct.keys)
  )
    return step
  const place = bind()
  const finder = place?.window.bundleId === 'com.apple.finder'
  const ordinary = finder && MAIL_SEND.includes(direct.keys)
  const draft = EDIT_TEXT.includes(direct.keys) && place?.content && place.draft

  if (!ordinary && !draft) return step

  return ordinaryShortcut(step, draft ? { ...direct, draft } : direct)
}

function readStep(value: unknown, place: string | null): WorkStep | null {
  if (!record(value)) return null
  const move = readMoveFile(value)

  if (move)
    return {
      direct: move,
      selector: null,
      step: null,
      said: value,
      ends: null,
      recipient: null,
      marked: false,
      mark: null,
      keepsGoing: false,
    }
  const { ends: said, until_stopped: until, what, to, n, ...input } = value
  const call = readCall('act', input)

  if (
    !call ||
    (said !== undefined && said !== 'send' && said !== 'delete') ||
    (until !== undefined && typeof until !== 'boolean') ||
    (what !== undefined && !WORK_KINDS.some((kind) => kind === what)) ||
    (to !== undefined && !isBarDestination(to)) ||
    (n !== undefined && (!Number.isSafeInteger(n) || !call.selector))
  )
    return null
  const { direct, step, selector } = call
  const keepsGoing = until === true

  if (keepsGoing && direct?.action !== 'window_scroll') return null
  // Said to be of a form, a button sends it, whatever it is called.
  const submits = what === 'form' && step?.action === 'click' && selector?.role === 'AXButton'
  const ends = endingOf(call, said) ?? (submits ? 'send' : null)
  const pays = ends === 'send' && !!selector && paysNow(selector.redactedLabel, false)
  // Of a payment it is how much and to whom, and of a deletion what goes: no window has to show
  // either as the person it writes to.
  const recipient = pays || ends === 'delete' ? null : (to?.trim() ?? null)
  const marked = ends === 'send' && !pays && (said === 'send' || direct?.action === 'keys')
  const mark =
    ends || what
      ? { ends, what: (what as WorkKind | undefined) ?? 'other', to: to?.trim() ?? place }
      : null

  const rest = { said: value, ends, recipient, marked, mark, keepsGoing }

  if (direct) return { direct, selector: null, step: null, ...rest }

  return step
    ? { direct: null, selector, step, ...rest, ...(n !== undefined && { n: n as number }) }
    : null
}

/** Null when any step is malformed: nothing runs from a list only half understood. */
export function readWorkSteps(value: unknown): WorkStep[] | null {
  if (!Array.isArray(value) || value.length > MAX_WORK_STEPS) return null
  const steps: WorkStep[] = []
  let place: string | null = null

  for (const item of value) {
    const step = readStep(item, place)

    if (!step) return null
    if (step.direct) place = placeOf(step.direct) ?? place
    steps.push(step)
  }

  return sendsOnReturn(steps, NO_DRAFTS)
}

/** Where a Return only ends what was written, by bundle id and by the name the person's Mac shows. */
const WRITING_APPS = new Set(
  (
    'com.apple.notes|com.apple.textedit|com.apple.iwork.pages|com.microsoft.word|notes|notas|note|' +
    'notizen|catatan|заметки|нотатки|notatki|メモ|메모|备忘录|備忘錄|โน้ต|textedit|editor de texto|' +
    'edición de texto|pages|word|microsoft word|notepad|wordpad|winword|' +
    'com.apple.iwork.numbers|com.microsoft.excel|org.libreoffice.script|numbers|excel|' +
    'microsoft excel|libreoffice|libreoffice calc|com.apple.ical|com.apple.reminders|calendar|' +
    'calendário|calendario|calendrier|kalender|reminders|lembretes|recordatorios|rappels|erinnerungen'
  ).split('|'),
)

/**
 * Return after a text may send it, also a text from the call before. Right after a search box it
 * searches, and in an app for writing it starts a new line. `app`: the one in front now.
 */
export function sendsOnReturn(steps: readonly WorkStep[], drafts: Drafts, app = ''): WorkStep[] {
  let now = drafts
  let front = app
  let searching = false

  return steps.map((given) => {
    const said = given.asked ?? given

    if (said.step?.action === 'type_text') searching = !isDraft(said)
    else if (!returns(said.direct)) searching = false
    if (said.direct?.action === 'open_url') front = ''
    if (said.direct?.action === 'open_app' || said.direct?.action === 'switch_app')
      front = said.direct.app.trim()
    // A model often marks the Return of a search as sending a form. With an addressee it is not one.
    const search =
      searching &&
      said.direct?.action === 'keys' &&
      /^(?:return|enter)$/i.test(said.direct.keys) &&
      said.mark?.what === 'form' &&
      !said.recipient
    const plainReturn = said.direct && (!said.ends || search) && returns(said.direct)
    const stays = plainReturn && (searching || WRITING_APPS.has(front.toLowerCase()))
    const sends = plainReturn && !stays && hasDraft(now)
    const mark: WorkMark = { what: 'other', to: said.recipient, ...said.mark, ends: 'send' }
    const step: WorkStep = sends
      ? { ...said, ends: 'send', mark, asked: said }
      : stays
        ? { ...said, ends: null, marked: false, mark: said.ends ? null : said.mark, stays }
        : said

    now = afterStep(now, step)
    // The search is done: another Return goes to whatever it opened.
    if (returns(said.direct)) searching = false

    return step
  })
}

export const typedIn = (steps: readonly WorkStep[]) =>
  steps.flatMap(({ step }) => (step?.action === 'type_text' ? [step.args.text] : []))
