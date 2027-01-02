// How an approved input reaches the driver (MEP-1926). The driver lends the front window for two
// seconds at most when another one was in front, so a long input goes in parts and the destination
// is judged again before each. It also drops an input when something opened or the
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
  /** Waits until the app answers again, and tells whether it has the same windows. */
  answers: (action: Action) => Promise<boolean>
  /** The field as the conversation read it, and as it is now. */
  field: (action: Action) => Promise<{ before: Field; now: Field } | undefined>
  /** Makes the window of an input that goes to the front the active one. */
  raise: (action: Action) => Promise<boolean>
  wait: (ms: number) => Promise<void>
  now: () => number
}
/** `doubt` when typing stopped midway and nobody knows what the field has. */
export type Delivered<T> = { result: T; doubt?: Action }

/** How long a part may take, what each step and letter of it does, and the longest text of a step. */
const MAC = { part: 1000, step: 160, letter: 8, piece: 80 }
const WINDOWS = { part: 1200, step: 36, letter: 4, piece: 200 }
/** The driver gives the front back after this long, or sooner when a step keeps it waiting. */
const LOAN_MS = 2000
const SETTLE_MS = 300
const CUT = 'input interrupted: desktop changed after target validation'
const MOVED = 'input interrupted: focus moved away from the guarded window'
const EXPIRED = 'input interrupted: borrowed focus expired'
const HELD = 'prior desktop action has not released focus'
const STALLED = 'input_delivery_stalled'
const UNFOCUSED = 'the addressed element did not acquire keyboard focus; no key was dispatched'
const TYPING_NEXT =
  'Something opened while the text went in, such as a list of suggestions, so part of it may be there. Read the window again and put the whole text in that field with set_value, which replaces what it has.'
const KEY_NEXT =
  'The focus moved while the key was going in, so it probably had no effect. List the windows and read this one again. Send the key once more only if nothing changed.'

const note = (text: string) => ({ type: 'text', text })
const textOf = ({ tool, args }: Action) =>
  tool === 'type_text' && typeof args.text === 'string' ? args.text : ''
const number = (value: unknown) => (typeof value === 'number' && value > 0 ? value : 0)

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

  if (hands.platform === 'linux' || !works.some((work) => hands.front(work))) return [works]
  const pace = hands.platform === 'darwin' ? MAC : WINDOWS
  const letterMs = (args: Args) => pace.letter + number(args.delay_ms)
  const parts: Work[][] = []
  let spent = Infinity

  for (const work of works) {
    const size = Math.max(
      1,
      Math.min(pace.piece, Math.floor((pace.piece * pace.letter) / letterMs(work.args))),
    )
    const text = textOf(work)
    const units =
      text.length > size
        ? pieces(text, size).map((piece) => ({ ...work, args: { ...work.args, text: piece } }))
        : [work]

    for (const unit of units) {
      const cost =
        pace.step + number(batch.args.delay_ms) + textOf(unit).length * letterMs(unit.args)

      // One call alone has room for one text.
      if (spent + cost > pace.part || batch.tool !== 'run_steps') {
        parts.push([])
        spent = 0
      }
      parts.at(-1)?.push(unit)
      spent += cost
    }
  }

  return parts
}

/** What another key opens may come after the look, and would get the rest. */
const movesOnly = ({ args }: Action) =>
  /^(?:tab|up|down|left|right|home|end|pageup|pagedown)$/iu.test(String(args.key)) &&
  [args.modifiers ?? []].flat().length === 0

/** Which of these the driver stopped at, or null when it does not say. */
function stoppedAt(part: readonly Work[], batch: Batch, said: string): number | null {
  if (batch.tool !== 'run_steps') return 0
  const at = Number(/step (\d+) of \d+ failed/.exec(said)?.[1]) - 1

  return at >= 0 && at < part.length ? at : null
}

/** Why the driver refused the step it stopped at, in its own words: those of a window may come after. */
function reasonOf(batch: Batch, at: number | null, said: string): string {
  if (batch.tool !== 'run_steps') return said
  const line = said.split('\n').find((text) => text.startsWith(`${String((at ?? 0) + 1)}. `))

  return line?.replace(/^\d+\. \w+ ERROR \(action\): /u, '') ?? ''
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
    const began = hands.now()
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
    const took = hands.now() - began
    const said = done.content.map((one) => (one as { text?: string }).text ?? '').join('\n')
    const at = stoppedAt(part, batch, said)
    const why = reasonOf(batch, at, said)
    const action = at === null ? undefined : part[at]
    const windows = hands.platform === 'win32' && !done.uncertainExecution
    const key = action?.tool === 'press_key' && why.startsWith(MOVED)
    const cut = action?.tool === 'type_text' && why.startsWith(CUT)
    /** Not one piece of a longer text: the field would be left with that piece alone. */
    const whole = !!action && textOf(action) === textOf(batch.actions[action.step]!)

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
    // Before its two seconds end, the loan only expires while the driver waits between two steps. That
    // step, and one that asks for the window after that, is refused before its first key or letter.
    const waited = (took < LOAN_MS && why.startsWith(EXPIRED)) || why.startsWith(HELD)
    const typed = /^(?:press_key|type_text)$/u.test(action?.tool ?? '')
    // With a point, the driver clicks there first, and that click may already have gone.
    const pointed = action?.args.x !== undefined

    if (windows && action && at && !pointed && retried !== action.step && typed && waited) {
      retried = action.step
      parts.unshift(part.slice(at))
      content.push(note('The app took long between two steps, so the rest went in another part.'))
      continue
    }
    // The key went in whole and the app was too busy to take it, as one that has just opened. It stays
    // in front until it does, so what comes next waits for it, and the key is never sent again.
    const more = at !== null && (at + 1 < part.length || parts.length > 0)

    if (
      windows &&
      action?.tool === 'press_key' &&
      more &&
      !pointed &&
      why.startsWith(STALLED) &&
      movesOnly(action) &&
      (await hands.answers(action))
    ) {
      content.push(note('The app took long to take a key, so the rest waited for it.'))
      if (at + 1 < part.length) parts.unshift(part.slice(at + 1))
      continue
    }
    // An app that a program opened may be in front with a window that is not the active one. The driver
    // then finds no cursor in it and sends nothing.
    if (
      hands.platform === 'darwin' &&
      !done.uncertainExecution &&
      action &&
      at !== null &&
      retried !== action.step &&
      why.startsWith(UNFOCUSED) &&
      hands.front(action) &&
      (await hands.raise(action))
    ) {
      retried = action.step
      parts.unshift(part.slice(at))
      content.push(
        note('The window was not the active one, so it came forward and the input went again.'),
      )
      continue
    }
    if (windows && action && at !== null && cut && whole && (await fill(action, hands))) {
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
