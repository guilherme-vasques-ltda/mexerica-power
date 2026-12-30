import { useEffect, useRef } from 'react'

import { t } from '../../i18n'

import { STOP_CONFIRMATION_TIMEOUT, STOP_NOTICE_INTERVAL } from './stopAnnouncement'

import type { StopAnnouncement } from './stopAnnouncement'

export function ReplyAnnouncement({
  name,
  reply,
  running,
  stop,
}: {
  name: string
  reply?: string
  running?: boolean
  stop?: StopAnnouncement
}) {
  const region = useRef<HTMLSpanElement>(null)
  const stopId = stop?.id
  const outcome = stop?.outcome
  const previous = useRef({ running, reply, stopId, pendingFinish: false })
  const notice = useRef({ id: stopId, started: 0, done: false })

  useEffect(() => {
    const before = previous.current
    const finished =
      !running &&
      Boolean(reply) &&
      (before.running || (running === undefined && before.reply !== reply))
    // A normal finish can arrive while the Stop request is still in flight.
    const pendingFinish =
      stopId !== undefined &&
      (finished || (before.stopId === stopId && before.reply === reply && before.pendingFinish))

    previous.current = { running, reply, stopId, pendingFinish }
    if (!region.current || (stopId !== undefined && outcome !== 'send-failed')) return
    if (running || !reply || (stopId === undefined && before.stopId !== undefined)) {
      if (stopId === undefined) region.current.textContent = ''
    } else if (finished || pendingFinish) {
      previous.current.pendingFinish = false
      region.current.textContent = `${name}: ${t('Reply finished')}`
    }
  }, [name, outcome, reply, running, stopId])

  useEffect(() => {
    const live = region.current

    if (!live) return
    if (stopId === undefined) {
      notice.current = { id: undefined, started: 0, done: false }

      return
    }
    if (notice.current.id !== stopId) {
      notice.current = { id: stopId, started: Date.now(), done: false }
      live.textContent = `${name}: ${t('Stop requested')}`
    }
    const { started, done } = notice.current

    // On mount a previous attempt is history. Refusals and local-only stops use the existing toast.
    if (!started || done || outcome === 'stopped-locally' || outcome === 'send-failed') return
    const earliest = started + (outcome ? STOP_NOTICE_INTERVAL : STOP_CONFIRMATION_TIMEOUT)
    const timer = setTimeout(
      () => {
        notice.current.done = true
        live.textContent = `${name}: ${outcome === 'stopped' ? t('Stopped by you') : t('Could not confirm that the agent stopped.')}`
      },
      Math.max(0, earliest - Date.now()),
    )

    return () => clearTimeout(timer)
  }, [name, outcome, stopId])

  return (
    <span ref={region} role="status" aria-live="polite" aria-atomic="true" className="sr-only" />
  )
}
