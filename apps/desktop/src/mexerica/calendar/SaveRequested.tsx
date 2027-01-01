// Everything a change asked for, so the person knows what trying again sends.
import { t } from '../../i18n'

import { eventWhen } from './eventWhen'
import { otherGuests } from './googleEventForm'

import type { SaveMarkOf } from './savingState'

export function SaveRequested({ save: { asked, original, input } }: { save: SaveMarkOf }) {
  const before = otherGuests(original)
  const added = input.attendees?.filter((email) => !before.includes(email)) ?? []
  const removed = input.attendees ? before.filter((email) => !input.attendees?.includes(email)) : []
  const lines = [
    t('Requested: {when}', { when: eventWhen(asked) }),
    input.title !== undefined && `${t('Title')}: ${input.title}`,
    input.location !== undefined &&
      (input.location ? `${t('Location')}: ${input.location}` : t('Location removed|calendarSave')),
    added.length > 0 && t('Guests added: {guests}', { guests: added.join(', ') }),
    removed.length > 0 && t('Guests removed: {guests}', { guests: removed.join(', ') }),
    input.description !== undefined && `${t('Description')}: ${input.description}`,
  ]

  return (
    <div>
      {lines.filter(Boolean).map((line) => (
        <p key={String(line)} className="whitespace-pre-wrap break-words">
          {line}
        </p>
      ))}
    </div>
  )
}
