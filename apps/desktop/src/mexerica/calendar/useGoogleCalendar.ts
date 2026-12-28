// The Google calendars and calendars by link on the grid, and the person's own changes to their
// Google events. A server without calendars answers no state, and the layer is not offered.
import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useMemo } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { agendasKey, useAgendas } from '../agendas/use-agendas'

import { googleWindow, hasCalendars } from './calendarGoogle'

import type {
  GoogleCalendarEvent,
  GoogleCalendarEventInput,
  GoogleCalendarEventRef,
} from '../../../shared/mexerica/google-calendar'

/** The events of the days on screen; nothing on a server from before calendars. */
export function useGoogleCalendarLayer(teamId: string, days: readonly Date[]) {
  const state = useAgendas(teamId).data
  const span = useMemo(() => googleWindow(days), [days])
  const enabled = hasCalendars(state) && span !== null
  const query = useQuery(
    {
      queryKey: [...agendasKey(teamId), 'events', span?.from ?? '', span?.to ?? ''],
      queryFn: () =>
        window.api.mexericaGoogleCalendarEvents(teamId, span?.from ?? '', span?.to ?? ''),
      enabled,
      refetchInterval: 5 * 60_000,
      placeholderData: (previous) => previous,
    },
    queryClient,
  )

  useEffect(() => {
    if (query.error) toast.apiError(t('Could not load your calendars'), query.error)
  }, [query.error])

  return {
    available: enabled,
    state: state ?? null,
    events: enabled ? (query.data?.events ?? []) : [],
    sources: enabled ? (query.data?.sources ?? []) : [],
  }
}

const refresh = (teamId: string) => queryClient.invalidateQueries({ queryKey: agendasKey(teamId) })

export const eventRef = (event: GoogleCalendarEvent): GoogleCalendarEventRef => ({
  accountId: event.accountId ?? '',
  calendarId: event.calendarId ?? '',
  eventId: event.id,
})

/** Creating, changing and removing the person's own Google events; failures go to the toast. */
export function useGoogleEventChanges(teamId: string) {
  const save = useMutation(
    {
      mutationFn: ({
        ref,
        input,
      }: {
        ref: GoogleCalendarEventRef
        input: GoogleCalendarEventInput
      }) =>
        ref.eventId
          ? window.api.mexericaGoogleCalendarUpdateEvent(teamId, ref, input)
          : window.api.mexericaGoogleCalendarCreateEvent(teamId, ref, input),
      onSuccess: () => toast.success(t('Event saved')),
      onError: (err) =>
        toast.apiError(t('Could not save the event'), err, {
          fallback: t('Check your connection and try again.'),
        }),
      onSettled: () => refresh(teamId),
    },
    queryClient,
  )
  const remove = useMutation(
    {
      mutationFn: (event: GoogleCalendarEvent) =>
        window.api.mexericaGoogleCalendarDeleteEvent(teamId, eventRef(event)),
      onSuccess: () => toast.success(t('Event deleted')),
      onError: (err) =>
        toast.apiError(t('Could not delete the event'), err, {
          fallback: t('Check your connection and try again.'),
        }),
      onSettled: () => refresh(teamId),
    },
    queryClient,
  )

  return { save, remove }
}
