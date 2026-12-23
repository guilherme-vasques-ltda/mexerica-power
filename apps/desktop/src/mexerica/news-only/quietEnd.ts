// MEP-1768: the server ends an automation run that found nothing new with `quiet`, and that end shows
// no system notification. An error on this computer still does.
import type { Tab } from '../../components/agent/panel/model'

const quietStreams = new Set<string>()

export function noteTurnEnd(streamId: string, frame: { quiet?: unknown }) {
  if (frame.quiet === true) quietStreams.add(streamId)
  else quietStreams.delete(streamId)
}

export function takeQuietEnd(streamId: string, tabs: readonly Pick<Tab, 'streamId' | 'error'>[]) {
  if (!quietStreams.delete(streamId)) return false

  return !tabs.some((tab) => tab.streamId === streamId && tab.error)
}
