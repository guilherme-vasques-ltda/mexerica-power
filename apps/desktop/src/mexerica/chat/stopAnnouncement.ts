import type { Tab } from '../../components/agent/panel/model'
import type { RuntimeExecution } from '../../lib/runtimeExecution'

export const STOP_NOTICE_INTERVAL = 600
export const STOP_CONFIRMATION_TIMEOUT = 15_000

export type StopAttempt = {
  id: number
  streamId: string | null
  prompt: string | undefined
  before: RuntimeExecution | undefined
  status: 'sending' | 'requested' | 'stopped-locally' | 'send-failed' | 'unconfirmed'
}

export type StopAnnouncement = {
  id: number
  outcome?: 'stopped' | 'unconfirmed' | 'stopped-locally' | 'send-failed'
}

export function lastStopPrompt(tab: Tab) {
  return tab.messages.findLast((message) => message.role === 'user')?.id
}

export function sameStopTurn(tab: Tab, attempt: StopAttempt) {
  return (
    (!tab.streamId || !attempt.streamId || tab.streamId === attempt.streamId) &&
    lastStopPrompt(tab) === attempt.prompt
  )
}

function stopReason(state?: RuntimeExecution) {
  return (state?.lastOutcome as { result?: { stopReason?: unknown } } | undefined)?.result
    ?.stopReason
}

export function runtimeConfirmedStop(state?: RuntimeExecution) {
  return state?.phase === 'cancelled' || stopReason(state) === 'cancelled'
}

export function stopAnnouncement(tab: Tab): StopAnnouncement | undefined {
  const attempt = tab.stopAttempt

  if (!attempt || !sameStopTurn(tab, attempt)) return undefined
  const { id, status, before } = attempt

  if (status === 'stopped-locally' || status === 'send-failed' || status === 'unconfirmed')
    return { id, outcome: status }
  if (status === 'sending') return { id }

  const now = tab.runtimeState

  if (!now || now === before || now.schemaVersion !== 2) return { id }
  if (before?.epoch && now.epoch && before.epoch !== now.epoch)
    return { id, outcome: 'unconfirmed' }
  if (now.revision != null && before?.revision != null && now.revision <= before.revision)
    return { id }
  if (now.state === 'disconnected' || now.phase === 'failed') return { id, outcome: 'unconfirmed' }
  if (runtimeConfirmedStop(now) && !runtimeConfirmedStop(before)) return { id, outcome: 'stopped' }
  if (stopReason(now) !== undefined) return { id, outcome: 'unconfirmed' }

  return { id }
}
