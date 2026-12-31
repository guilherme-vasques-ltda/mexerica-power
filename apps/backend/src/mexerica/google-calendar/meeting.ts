// What only the person sees of a Google event: the video meeting to join, or that the calendar
// only says the time is busy.
import type { CalendarView } from './events-model'
import type { GoogleEvent } from './google'

function httpsAddress(value: string | undefined): string | null {
  const url = value ? URL.parse(value) : null

  return url?.protocol === 'https:' && !url.username && !url.password ? url.href : null
}

/** The conference's video address, then the Meet link; never one read from free text. */
function meetingLink(event: GoogleEvent): string | null {
  for (const entry of event.conferenceData?.entryPoints ?? []) {
    const address = entry.entryPointType === 'video' ? httpsAddress(entry.uri) : null

    if (address) return address
  }

  return httpsAddress(event.hangoutLink)
}

function onlyBusy(event: GoogleEvent, accessRole: CalendarView['accessRole'] | undefined) {
  if (accessRole === 'freeBusyReader') return true
  const concealed = event.visibility === 'private' || event.visibility === 'confidential'

  return accessRole === 'reader' && concealed && !event.summary
}

export function personFields(
  event: GoogleEvent,
  accessRole: CalendarView['accessRole'] | undefined,
) {
  if (onlyBusy(event, accessRole)) {
    return { busyOnly: true as const, location: null, attendees: [], meetingLink: null }
  }

  return { meetingLink: meetingLink(event) }
}
