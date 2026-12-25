// A meeting stays with who recorded it when another account takes this window: it is put away, and
// comes back in the bar when that person signs in again.
import { t } from '../../i18n'

import { forgetMeeting, keepMeeting, keptMeetings } from './keptMeetings'
import {
  cancelLocalMeeting,
  dismissMeetingRecovery,
  getLocalMeetingSnapshot,
  showKeptMeeting,
  stopAndSaveLocalMeeting,
  subscribeLocalMeeting,
} from './localMeetingSession'

const phase = () => getLocalMeetingSnapshot().phase
/** The meeting on disk that the bar shows: it stays there until it is saved or let go. */
let returned: number | undefined

function nextStep(): Promise<void> {
  return new Promise((resolve) => {
    const stop = subscribeLocalMeeting(() => {
      stop()
      resolve()
    })
  })
}

/**
 * Leaves nothing of a meeting in this window. A recording ends here: its account is no longer the
 * one in use, so it is neither transcribed nor saved, and its audio is kept. Rejects, leaving the
 * meeting where it was, when it could not be put away.
 */
export async function putMeetingAway(): Promise<void> {
  if (phase() === 'starting') cancelLocalMeeting()
  if (phase() === 'recording') await stopAndSaveLocalMeeting()
  while (phase() === 'transcribing' || phase() === 'saving') await nextStep()
  const { recovery } = getLocalMeetingSnapshot()

  if (!recovery) return
  await keepMeeting(recovery, returned)
  returned = undefined
  dismissMeetingRecovery()
}

/** Whether this window has the meeting to itself, for as long as its page lives. */
function claim(key: number): Promise<boolean> {
  return new Promise((resolve) => {
    navigator.locks
      // Waits a moment for the page this one replaced to let go of it.
      .request(
        `mexerica-kept-meeting-${String(key)}`,
        { signal: AbortSignal.timeout(1_000) },
        () => {
          resolve(true)

          return new Promise(() => {})
        },
      )
      .catch(() => resolve(false))
  })
}

/** Shows a meeting put away for `userId`, one per window: another comes the next time it opens. */
export async function returnKeptMeeting(userId: string): Promise<void> {
  const read = () => keptMeetings(userId, window.api?.apiUrlSync?.() ?? '').catch(() => [])

  for (const { key } of await read()) {
    if (phase() !== 'idle') return
    if (!(await claim(key))) continue
    // Read again: the window that had it may have saved it meanwhile.
    const meeting = (await read()).find((kept) => kept.key === key)?.meeting

    // Also when a recording started meanwhile: the meeting waits for the next time.
    if (!meeting || phase() !== 'idle') continue
    returned = key
    showKeptMeeting(
      meeting,
      meeting.saved ? t('Audio kept for download') : t('Could not save meeting note'),
    )
    const stop = subscribeLocalMeeting(() => {
      if (phase() !== 'idle') return
      stop()
      if (returned === key) void forgetMeeting(key).catch(() => undefined)
      returned = undefined
    })

    return
  }
}
