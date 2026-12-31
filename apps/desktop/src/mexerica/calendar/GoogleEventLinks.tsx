// The three ways out of an event: join the meeting, copy its link, or open it on Google.
import { Copy, ExternalLink, Video } from 'lucide-react'

import { googleEventPage, httpsAddress } from '../../../shared/mexerica/google-calendar'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { copyLinkWithFeedback } from '../../lib/copyLink'

import type { GoogleCalendarEvent } from '../../../shared/mexerica/google-calendar'

const open = (url: string) =>
  void window.api.appOpenExternal(url).catch(() => toast.error(t('Could not open in browser')))

export function GoogleEventLinks({ event }: { event: GoogleCalendarEvent }) {
  const meeting = event.busyOnly ? null : httpsAddress(event.meetingLink)?.href
  const page = googleEventPage(event.htmlLink)

  if (!meeting && !page) return null

  return (
    <div className="flex flex-wrap gap-2">
      {meeting && (
        <>
          <Button size="sm" onClick={() => open(meeting)}>
            <Video aria-hidden className="size-3.5" />
            {t('Join meeting')}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              void copyLinkWithFeedback(meeting, (value) => navigator.clipboard.writeText(value), {
                onSuccess: () => toast.success(t('Link copied')),
                onError: () => toast.error(t('Could not copy the link')),
              })
            }
          >
            <Copy aria-hidden className="size-3.5" />
            {t('Copy meeting link')}
          </Button>
        </>
      )}
      {page && (
        <Button variant="secondary" size="sm" onClick={() => open(page)}>
          <ExternalLink aria-hidden className="size-3.5" />
          {t('Open in Google Calendar')}
        </Button>
      )}
    </div>
  )
}
