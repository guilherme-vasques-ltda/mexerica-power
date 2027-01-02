// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The message the question shows before it goes: what its field holds now, never what the AI wrote.
import { areShownFiles, isShownMessage } from '../../../../../../packages/skyberga/src/bar.ts'
import { holdsSecret } from './saved/secrets.ts'
import { sameSurface } from './surface-policy.ts'
import { textFingerprint } from './step-draft.ts'

import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { MessageFrom } from './execution-adapter.ts'
import type { Beside } from './message-beside.ts'
import type { HoldFor } from './hold.ts'
import type { DraftCheck } from './step-draft.ts'
import type { CaptureAdmission, SurfaceIdentity } from './safety-gate.ts'

/** The rules for secrets are for short texts, so a long one is read in parts that overlap. */
const PART = 2000
const OVERLAP = 200

function hasSecret(text: string) {
  for (let from = 0; from === 0 || from + OVERLAP < text.length; from += PART - OVERLAP)
    if (holdsSecret(text.slice(from, from + PART))) return true

  return false
}

/** Marks that are not seen, or that turn what is read, such as the ones for the right to left. */
const UNSEEN = /[^\P{Cc}\n]|[\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff\ufffc]/gu

/** What a field holds in the place of an image, a file or anything else that is not text. */
const OBJECT = '\ufffc'

/**
 * What a question shows, and the mark of the whole text a yes to it is good for. `files`: what goes
 * too and is beside the field, with `beside` as its mark. `partial`: the question cannot show all
 * that would go.
 */
export type MessageShown = {
  message?: string | null
  mark: string | null
  files?: string[]
  beside?: string
  partial?: true
}
/** What a field holds and, where the window can be looked at around it, what waits beside it. */
export type MessageRead = string | { text: string; beside: Beside } | null

export function messageShown(raw: string | null, exact = false): MessageShown {
  if (raw === null) return { mark: null }
  const mark = textFingerprint(raw)
  const lines = raw.replace(/\r\n?/gu, '\n')
  const text = exact
    ? lines
    : lines
        .replace(/[\u2028\u2029]/gu, '\n')
        .replace(/\t/gu, ' ')
        .replace(UNSEEN, '')
        .trim()

  const whole = { mark, ...(raw.includes(OBJECT) && { partial: true as const }) }

  if (!isShownMessage(text) || (exact && whole.partial)) return whole

  return { message: hasSecret(text) ? null : text, ...whole }
}

/** The names are shown whole, and never one that holds a password or a code. */
function withBeside(shown: MessageShown, { names, mark }: Beside): MessageShown {
  if (!names?.length) return { ...shown, beside: mark, ...(!names && { partial: true as const }) }
  if (!areShownFiles(names) || names.some(hasSecret))
    return { ...shown, beside: mark, partial: true as const }

  return { ...shown, beside: mark, files: names }
}

/** Whether a yes to one of them is good for the other. */
export const sameShown = (a: MessageShown, b: MessageShown) =>
  a.mark === b.mark && a.beside === b.beside

/** Whether something the yes was for can no longer be read. */
export const lostSight = (now: MessageShown, before: MessageShown) =>
  (now.mark === null && before.mark !== null) ||
  (now.beside === undefined && before.beside !== undefined)

export type MessageDeps = {
  checkCapture: (grant: SkybergaGrant) => CaptureAdmission
  /** The texts of the fields of a form, all from one look at the page. Null when any was not read. */
  readFields: (
    window: SurfaceIdentity,
    drafts: readonly DraftCheck[],
    signal: AbortSignal,
  ) => Promise<string[] | null>
  readMessage: (
    window: SurfaceIdentity,
    from: MessageFrom,
    signal: AbortSignal,
  ) => Promise<MessageRead>
}
export const NOT_READ: MessageShown = { mark: null }

/** Reads this window only while it may be looked at. The app may be busy the first time. */
async function readHere<T>(
  { checkCapture }: Pick<MessageDeps, 'checkCapture'>,
  grant: SkybergaGrant,
  window: SurfaceIdentity,
  signal: AbortSignal,
  read: () => Promise<T | null>,
) {
  const here = () => {
    const now = checkCapture(grant)

    return !signal.aborted && now.kind === 'allowed' && sameSurface(now.surface, window)
  }

  if (!here()) return null
  const once = () => read().catch(() => null)
  const raw = (await once()) ?? (await once())

  return here() ? raw : null
}

/** The message in this window. */
export async function readShown(
  deps: Pick<MessageDeps, 'checkCapture' | 'readMessage'>,
  grant: SkybergaGrant,
  window: SurfaceIdentity,
  from: MessageFrom,
  signal: AbortSignal,
): Promise<MessageShown> {
  const read = () => deps.readMessage(window, from, signal)
  const found = await readHere(deps, grant, window, signal, read)
  const { text, beside } = found && typeof found === 'object' ? found : { text: found }
  // A click says nothing of where the text it sends is: the cursor may be in another box.
  const sure = from.draft || from.byCursor
  const shown = sure ? messageShown(text, process.platform === 'win32') : NOT_READ

  return beside ? withBeside(shown, beside) : shown
}

/** What each of these fields of this window holds. None, when any of them was not read. */
export async function readFieldsShown(
  deps: Pick<MessageDeps, 'checkCapture' | 'readFields'>,
  grant: SkybergaGrant,
  window: SurfaceIdentity,
  drafts: readonly DraftCheck[],
  signal: AbortSignal,
): Promise<MessageShown[]> {
  const read = () => deps.readFields(window, drafts, signal)
  const texts = await readHere(deps, grant, window, signal, read)

  return texts?.map((text) => messageShown(text)) ?? []
}

/** Only a question about sending has a message. */
export const withMessage = (question: HoldFor, { message, files }: MessageShown): HoldFor =>
  question.kind === 'send'
    ? { ...question, ...(message !== undefined && { message }), ...(files && { files }) }
    : question

/**
 * Asks, and asks again when the message is another one by the time of the yes: that yes was not for
 * it. `changed` when it can no longer be read, and `partial` when it cannot be shown whole.
 */
export async function askShowing<Held>(
  question: HoldFor,
  read: () => Promise<MessageShown>,
  ask: (question: HoldFor) => Promise<Held>,
): Promise<Held | 'changed' | 'partial'> {
  if (question.kind !== 'send') return ask(question)
  let shown = await read()

  for (;;) {
    if (shown.partial) return 'partial'
    const held = await ask(withMessage(question, shown))

    if (!held || typeof held !== 'object') return held
    const now = await read()

    if (!now.partial && sameShown(now, shown)) return held
    if (lostSight(now, shown)) return 'changed'
    shown = now
  }
}
