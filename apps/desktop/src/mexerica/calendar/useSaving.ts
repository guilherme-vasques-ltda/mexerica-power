// The changes of this session, wired to the server, the toasts and the calendar reads.
import { useCallback, useSyncExternalStore } from 'react'

import { parseAtlasError } from '../../api/errors'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { agendasKey } from '../agendas/use-agendas'

import { keepFocus } from './focusSaved'
import { createSaveStore } from './savingStore'

import type { GoogleCalendarEvent } from '../../../shared/mexerica/google-calendar'
import type { SaveScope } from './savingStore'

export const saveStore = createSaveStore({
  write: (teamId, ref, input) => window.api.mexericaGoogleCalendarUpdateEvent(teamId, ref, input),
  read: (teamId, from, to) => window.api.mexericaGoogleCalendarEvents(teamId, from, to),
  failure: (error) => {
    const { code, details } = parseAtlasError(error)
    // The app keeps the status of a 4xx answer only: those wrote nothing.
    const { status, event } = (details ?? {}) as { status?: unknown; event?: GoogleCalendarEvent }

    return { code, event, refused: code !== undefined && typeof status === 'number' }
  },
  later: (work, ms) => {
    const timer = setTimeout(work, ms)

    return () => clearTimeout(timer)
  },
  saved: () => toast.success(t('Event saved')),
  refused: (error) =>
    toast.apiError(t('Could not save the event'), error, {
      fallback: t('Check your connection and try again.'),
    }),
  unread: () =>
    toast.error(
      t('Could not save the event'),
      t('We could not read your calendar, so nothing was sent.'),
    ),
  gone: () =>
    toast.error(
      t('Could not save the event'),
      t('It was deleted or moved to another day on Google.'),
    ),
  attention: (phase, event) =>
    toast.info(
      phase === 'changed'
        ? t('Changed elsewhere|calendarSave')
        : t('We could not confirm that your change was saved.'),
      event.title || t('Untitled'),
    ),
  settled: (teamId) => void queryClient.invalidateQueries({ queryKey: agendasKey(teamId) }),
})

// Listens before the screen redraws, while the focused block is still where it was.
saveStore.subscribe(keepFocus)

export function useSaves({ teamId, userId }: SaveScope) {
  const read = useCallback(() => saveStore.entries({ teamId, userId }), [teamId, userId])

  return useSyncExternalStore(saveStore.subscribe, read)
}
