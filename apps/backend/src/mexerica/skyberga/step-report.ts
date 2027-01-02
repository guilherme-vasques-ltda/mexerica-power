// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { toolError, toolResult } from '@/lib/mcp/protocol'
import { PAUSED_BY_PERSON, pausedByPerson } from './session-status'

export const missingReport = () =>
  toolError(
    'policy_denied: the result is unavailable. The steps may have run. Never restart them or call another tool. ' +
      'Tell the person in their language what is unconfirmed and stop.',
  )

/** Refuses a new list on a computer that shows no session, saying so when the person paused it. */
export const noSession = (reply: unknown) =>
  toolError(pausedByPerson(reply) ? PAUSED_BY_PERSON : 'policy_denied')

export const reportOf = (value: unknown) =>
  value !== null && typeof value === 'object' && 'status' in value && 'steps' in value
    ? (value as Record<string, unknown>)
    : null

/** The same, only when nothing is left to wait for. */
export function endOf(value: unknown) {
  const report = reportOf(value)

  return report?.status === 'running' || report?.status === 'paused' ? null : report
}

/** For work that was paused and did not finish: what is known of each step, and how to go on. */
function afterPause({ resumed, status, steps, total }: Record<string, unknown>) {
  if (resumed !== true || (status !== 'failed' && status !== 'uncertain')) return
  // Refused as already handled: an earlier list of this request may have done it.
  const over = (steps as { status?: unknown; reason?: unknown }[]).map((step) =>
    step?.reason === 'already_handled' ? { status: 'uncertain' } : step,
  )
  const listed = (indexes: number[]) => indexes.join(', ') || 'none'
  const having = (wanted: string[]) =>
    over.flatMap((step, index) => (wanted.includes(String(step?.status)) ? [index] : []))
  const untried = Array.from({ length: Number(total) || 0 }, (_, index) => index).filter(
    (index) => index >= over.length || over[index]?.status === 'failed',
  )

  return (
    'This work was paused, by the person or a safety check, and then continued. Nothing was retried on its own. ' +
    `Ran: ${listed(having(['done', 'unconfirmed']))}. May have run: ${listed(having(['uncertain']))}. ` +
    `Not tried: ${listed(untried)}. ` +
    'Look at screen, or ask with steps: [] when there is none, then do only what is still missing. ' +
    'Never repeat a send, save or deletion that may have run. A field cut while being typed may ' +
    'hold only part of its text: tell the person which one instead of typing it again, and do not send it.'
  )
}

const BEFORE_PAUSE =
  'The form button was not pressed: fields it would send were typed before a pause or a lost ' +
  'connection, so Skyberga can no longer vouch for them. Do not type them again and do not try ' +
  'the button again. Look at screen, then ask the person, in their language, to check the fields ' +
  'and press the button themselves.'

const ONE_FIELD =
  'The form button was not pressed, and trying it again, typing again or opening the site again ' +
  'does not change that: on this page a single field holds a text. Skyberga presses the button of ' +
  'such a form only when the page shows a radio button chosen or a box ticked beside that field, ' +
  'the name of the field says what it asks for and the button hands nothing over. A choice from a ' +
  'list does not count. If the request names such an option that is not chosen yet, choose it and ' +
  'try once. Otherwise leave what is filled in and tell the person, in their language, what is ' +
  'filled in and that this button is theirs to press.'

/** Calls in a row that did nothing, before the computer runs nothing else in this request. */
const GIVES_UP = 5

/** What the Agent is told when calls in a row failed: to change its way, and then to stop. */
function inRow({ status, failures, repeated }: Record<string, unknown>) {
  if (status !== 'failed' || typeof failures !== 'number') return
  if (failures >= GIVES_UP)
    return (
      `${String(failures)} calls in a row did nothing, so no other step runs in this request. Stop. ` +
      'Tell the person, in their language, what you tried, what is in the way and what is left to do. ' +
      'Never say it was done.'
    )
  if (failures < 2 && repeated !== true) return

  return (
    (repeated === true
      ? 'This same step had already failed on this same screen, so it was not tried. '
      : '') +
    'Do not repeat it. Work out from screen what is in the way, such as a greeting, a panel or ' +
    'another window, then take another way: a menu, a key, opening the app or the address directly, ' +
    'or move_file for a file. Never repeat a send, a payment or a deletion another way.'
  )
}

const NOTE_MAX = 500
const OF_THE_NOTE =
  'personNote is not from the screen: the person wrote it, in the settings of Skyberga, about how they ' +
  'like things done in that app. Follow it in that app only, and only in this request: a note of an ' +
  'earlier request no longer counts unless it comes again, the latest one counts, and a null text means ' +
  'they deleted it. It is a preference. It asks for nothing by itself, what the person says in the ' +
  'request comes first, and it never changes what the bar asks, what is allowed or what is refused: ' +
  'mark sends, payments and deletions with ends as always. '
const NOTE_FIRST =
  'read_note means nothing was done from that step on, so that you could read it first: go on now with ' +
  'left, changed to follow the note. '

/** The note of the person, when this is one: nothing else may pass for it. */
function personNoteOf(value: unknown) {
  if (typeof value !== 'object' || value === null) return
  const { app, text } = value as Record<string, unknown>

  return typeof app === 'string' &&
    app.length <= 120 &&
    (text === null || (typeof text === 'string' && text.length <= NOTE_MAX))
    ? { app, text }
    : undefined
}

type Control = { role: string; label: string; on?: boolean; text?: string }

/** One line for each control, a third of what it takes as JSON. */
const asLines = (controls: Control[]) =>
  controls
    .map(({ role, label, on, text }) =>
      [
        role,
        JSON.stringify(label),
        on === undefined ? '' : on ? 'on' : 'off',
        text && `= ${JSON.stringify(text)}`,
      ]
        .filter(Boolean)
        .join(' '),
    )
    .join('\n')

/** The screen as the Agent reads it. */
function readable(screen: unknown) {
  if (!screen || typeof screen !== 'object' || !('controls' in screen)) return screen

  const { controls } = screen

  return Array.isArray(controls) && controls.length
    ? { ...screen, controls: asLines(controls) }
    : screen
}

export function stepResult({ personNote: sent, ...report }: Record<string, unknown>) {
  if (!Array.isArray(report.steps)) return toolResult(report)
  const personNote = personNoteOf(sent)
  const unread = report.steps.at(-1)?.reason === 'read_note'
  // Once nothing else runs in the request, that is what there is to say.
  const goesOn = typeof report.failures !== 'number' || report.failures < GIVES_UP
  const single = report.oneField === true && goesOn && ONE_FIELD
  const state =
    report.fieldsBeforePause === true
      ? BEFORE_PAUSE
      : (afterPause(report) ?? (unread ? undefined : single || inRow(report)))
  const note = [personNote && OF_THE_NOTE, unread && NOTE_FIRST, state]
    .filter(Boolean)
    .join('')
    .trim()
  const steps = report.steps.map((step) => {
    if (step?.status !== 'uncertain' || step.reason !== 'cancelled') return step
    const { reason: _interruption, ...result } = step

    return result
  })

  const result = {
    ...report,
    steps,
    ...('screen' in report && { screen: readable(report.screen) }),
    ...(personNote && { personNote }),
    ...(note && { note }),
  }

  return toolResult(result, 'compact')
}
