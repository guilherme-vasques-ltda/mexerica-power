import { t } from '../../i18n'

import type { GoogleCalendarAttendee } from '../../../shared/mexerica/google-calendar'

const responses: Record<string, string> = {
  accepted: t('Accepted'),
  declined: t('Declined'),
  tentative: t('Maybe'),
  needsAction: t('No answer yet'),
}

export function GoogleEventGuests({ guests }: { guests: GoogleCalendarAttendee[] }) {
  if (!guests.length) return null

  return (
    <div>
      <p className="text-xs font-medium text-primary">{t('Guests')}</p>
      <ul className="mt-1 space-y-0.5">
        {guests.map((guest) => (
          <li key={guest.email} className="break-words">
            {[
              guest.email,
              guest.self && t('You'),
              guest.organizer && t('Organizer'),
              responses[guest.responseStatus],
            ]
              .filter(Boolean)
              .join(' · ')}
          </li>
        ))}
      </ul>
    </div>
  )
}
