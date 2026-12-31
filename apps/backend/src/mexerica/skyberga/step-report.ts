// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { toolError, toolResult } from '@/lib/mcp/protocol'

export const missingReport = () =>
  toolError(
    'policy_denied: the result is unavailable. The steps may have run. Never restart them or call another tool. ' +
      'Tell the person in their language what is unconfirmed and stop.',
  )

/**
 * Refuses a new list on a computer that shows no session. A pause the person holds is told as such,
 * with the `busy_human` reason an action on a paused computer already gives.
 */
export function noSession(reply: unknown) {
  if ((reply as { kind?: unknown } | null | undefined)?.kind !== 'busy_human')
    return toolError('policy_denied')

  return toolError(
    'busy_human: the person paused Skyberga, so nothing ran and nothing will until they press ' +
      'Continue. Do not try again now. Tell them, in their language, that it is paused and to ' +
      'press Continue in the Skyberga bar, then ask you again.',
  )
}

export const reportOf = (value: unknown) =>
  value !== null && typeof value === 'object' && 'status' in value && 'steps' in value
    ? (value as Record<string, unknown>)
    : null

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

export function stepResult(report: Record<string, unknown>) {
  if (!Array.isArray(report.steps)) return toolResult(report)
  const note = report.fieldsBeforePause === true ? BEFORE_PAUSE : afterPause(report)
  const steps = report.steps.map((step) => {
    if (step?.status !== 'uncertain' || step.reason !== 'cancelled') return step
    const { reason: _interruption, ...result } = step

    return result
  })

  return toolResult({ ...report, steps, ...(note && { note }) })
}
