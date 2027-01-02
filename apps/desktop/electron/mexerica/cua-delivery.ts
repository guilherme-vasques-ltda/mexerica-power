// How an approved input reaches the driver (MEP-1926). The driver lends the front window for two
// seconds at most when another one was in front, so on a Mac a long input goes in parts and the
// destination is judged again before each. It also drops an input when something opened or the
// focus was still moving: what is known not to have run goes on from there, and nothing that may
// have run is ever sent twice.
import type { Action } from './cua-lock.ts'

type Args = Record<string, unknown>
type Result = { content: unknown[]; isError?: boolean; uncertainExecution?: boolean }
type Field = { value?: string; role?: string; label?: string; title?: string }
type Work = Action & { step: number }

export type Batch = { tool: string; args: Args; actions: readonly Action[] }
export type Hands<T extends Result> = {
  platform: NodeJS.Platform
  front: (action: Action) => boolean
  send: (tool: string, args: Args) => Promise<T>
  /** Why these may not go on, judged against the windows as they are now. */
  refusal: (actions: readonly Action[]) => Promise<string | undefined>
  /** Whether the app has the same windows as before the input. */
  still: (action: Action) => Promise<boolean>
  /** The field as the conversation read it, and as it is now. */
  field: (action: Action) => Promise<{ before: Field; now: Field } | undefined>
  /** The page a window shows, as the conversation read it, when it is the only one. */
  page: (action: Action) => string | undefined
  wait: (ms: number) => Promise<void>
}
/** `doubt` when typing stopped midway and nobody knows what the field has. */
export type Delivered<T> = { result: T; doubt?: Action }

const PART_MS = 1000
const STEP_MS = 160
const LETTER_MS = 8
const MAX_PIECE = 80
const SETTLE_MS = 300
const CUT = 'input interrupted: desktop changed after target validation'
const MOVED = 'input interrupted: focus moved away from the guarded window'
const UNFOCUSED = 'the addressed element did not acquire keyboard focus; no key was dispatched'
/** A shortcut of the window and its tabs: it does the same whatever has the cursor. */
const OF_WINDOW = /^(?:[tnwlrf1-9]|\[|\])$/iu
const TYPING_NEXT =
  'Something opened while the text went in, such as a list of suggestions, so part of it may be there. Read the window again and put the whole text in that field with set_value, which replaces what it has.'
const KEY_NEXT =
  'The focus moved while the key was going in, so it probably had no effect. List the windows and read this one again. Send the key once more only if nothing changed.'

const note = (text: string) => ({ type: 'text', text })
const textOf = ({ tool, args }: Action) =>
  tool === 'type_text' && typeof args.text === 'string' ? args.text : ''
const number = (value: unknown) => (typeof value === 'number' && value > 0 ? value : 0)
const letterMs = (args: Args) => LETTER_MS + number(args.delay_ms)

/** The text in pieces that end between words, so an app that corrects a word sees it whole. */
function pieces(text: string, size: number): string[] {
  const out: string[] = []
  let piece = ''

  for (const word of text.split(/(?<=\s)(?=\S)/u)) {
    if (piece && piece.length + word.length > size) {
      out.push(piece)
      piece = ''
    }
    if (word.length <= size) {
      piece += word
      continue
    }
    for (const { segment } of new Intl.Segmenter().segment(word)) {
      if (piece && piece.length + segment.length > size) {
        out.push(piece)
        piece = ''
      }
      piece += segment
    }
  }

  return piece ? [...out, piece] : out
}

function split(batch: Batch, hands: Pick<Hands<Result>, 'platform' | 'front'>): Work[][] {
  const works = batch.actions.map((action, step) => ({ ...action, step }))

  if (hands.platform !== 'darwin' || !works.some((work) => hands.front(work))) return [works]
  const parts: Work[][] = []
  let spent = Infinity

  for (const work of works) {
    const size = Math.max(1, Math.min(MAX_PIECE, Math.floor(640 / letterMs(work.args))))
    const text = textOf(work)
    const units =
      text.length > size
        ? pieces(text, size).map((piece) => ({ ...work, args: { ...work.args, text: piece } }))
        : [work]

    for (const unit of units) {
      const cost = STEP_MS + number(batch.args.delay_ms) + textOf(unit).length * letterMs(unit.args)

      if (spent + cost > PART_MS) {
        parts.push([])
        spent = 0
      }
      parts.at(-1)?.push(unit)
      spent += cost
    }
  }

  return parts
}

function ofWindow({ tool, args }: Action) {
  const held = Array.isArray(args.modifiers) ? args.modifiers.map(String) : []

  return (
    tool === 'press_key' &&
    OF_WINDOW.test(String(args.key)) &&
    held.some((name) => /^(?:cmd|command|meta)$/iu.test(name)) &&
    held.every((name) => /^(?:cmd|command|meta|shift)$/iu.test(name))
  )
}

/** Which of these the driver stopped at, or null when it does not say. */
function stoppedAt(part: readonly Work[], batch: Batch, said: string): number | null {
  if (batch.tool !== 'run_steps') return 0
  const at = Number(/step (\d+) of \d+ failed/.exec(said)?.[1]) - 1

  return at >= 0 && at < part.length ? at : null
}

/**
 * Puts the whole text in a field that shows only its beginning. Anything else in the field was
 * there before or came from the app, and only the model can tell what to do with it.
 */
async function fill<T extends Result>(action: Action, hands: Hands<T>): Promise<boolean> {
  const text = textOf(action)

  if (!text || action.token === undefined || /[\t\r\n]/.test(text)) return false
  const field = await hands.field(action)
  const has = field?.now.value

  if (!field || has === undefined || !text.startsWith(has)) return false
  if (has === field.before.value && has !== '') return false
  const { pid, window_id, token } = action
  const args = { pid, window_id, element_token: token, value: text }

  if (await hands.refusal([{ ...action, tool: 'set_value', args }])) return false
  if ((await hands.send('set_value', args)).isError) return false

  return (await hands.field(action))?.now.value === text
}

export async function deliver<T extends Result>(
  batch: Batch,
  hands: Hands<T>,
): Promise<Delivered<T>> {
  const parts = split(batch, hands)
  const content: unknown[] = []
  let retried = -1
  let started = false

  for (let part = parts.shift(); part; part = parts.shift()) {
    const [first] = part

    if (!first) continue
    const stopped = started ? await hands.refusal(part) : undefined

    if (stopped)
      return {
        result: {
          content: [...content, note(stopped), note(left(first, batch))],
          isError: true,
        } as unknown as T,
        ...(first.tool === 'type_text' ? { doubt: first } : {}),
      }
    started = true
    const done = await hands.send(
      batch.tool,
      batch.tool === 'run_steps'
        ? { ...batch.args, steps: part.map(({ tool, args }) => ({ tool, args })) }
        : first.args,
    )

    if (!done.isError) {
      if (!content.length && !parts.length) return { result: done }
      content.push(...done.content)
      if (!parts.length) return { result: { ...done, content } }
      continue
    }
    const said = JSON.stringify(done.content)
    const at = stoppedAt(part, batch, said)
    const action = at === null ? undefined : part[at]
    const windows = hands.platform === 'win32' && !done.uncertainExecution
    const key = action?.tool === 'press_key' && said.includes(MOVED)
    const cut = action?.tool === 'type_text' && said.includes(CUT)

    if (windows && action && at !== null && key && retried !== action.step) {
      // The driver refuses before it sends the key, and a window that opened says otherwise.
      await hands.wait(SETTLE_MS)
      if (await hands.still(action)) {
        retried = action.step
        parts.unshift(part.slice(at))
        content.push(note('The focus was still moving, so the key was sent again.'))
        continue
      }
    }
    // A browser a program opened has no cursor anywhere until someone clicks in it, and its address
    // bar does not take one. Its page does, and no key went out.
    const page =
      hands.platform === 'darwin' &&
      !done.uncertainExecution &&
      action &&
      said.includes(UNFOCUSED) &&
      ofWindow(action)
        ? hands.page(action)
        : undefined

    if (page && action && at !== null && page !== action.token) {
      const there = { ...action, token: page, args: { ...action.args, element_token: page } }

      if (!(await hands.refusal([there]))) {
        parts.unshift([there, ...part.slice(at + 1)])
        content.push(
          note('Nothing in the window had the cursor, so the shortcut went to its page.'),
        )
        continue
      }
    }
    if (windows && action && at !== null && cut && (await fill(action, hands))) {
      content.push(note('A list opened while typing, so the whole text was set in the field.'))
      if (at + 1 < part.length) parts.unshift(part.slice(at + 1))
      if (!parts.length) return { result: { content } as unknown as T }
      continue
    }
    const next = [...(cut ? [note(TYPING_NEXT)] : []), ...(key ? [note(KEY_NEXT)] : [])]
    const rest = content.length && action ? [note(left(action, batch))] : []
    const doubt = (action ? [action] : part).find(({ tool }) => tool === 'type_text')

    return {
      result: { ...done, content: [...content, ...done.content, ...next, ...rest] },
      ...(doubt ? { doubt } : {}),
    }
  }

  return { result: { content } as unknown as T }
}

const left = ({ step, tool }: Work, { actions }: Batch) =>
  `Stopped at action ${String(step + 1)} of ${String(actions.length)} (${tool}). What came before it ran; the rest did not. Do not send again what ran.` +
  (tool === 'type_text' ? ' Part of its text may already be there, so read the window first.' : '')
