// The Google calendars and calendars by link on the grid, and the person's own changes to their
// Google events. A server without calendars answers no state, and the layer is not offered.
import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useRef } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { agendasKey, useAgendas } from '../agendas/use-agendas'

import {
  aged,
  freshKey,
  mergeReading,
  outdatesAccounts,
  pruneReading,
  shownEvents,
  viewReading,
} from './calendarFreshness'
import { googleWindow, hasCalendars } from './calendarGoogle'
import { nextMoment, withSaves } from './savingState'
import { saveStore, useSaves } from './useSaving'

import type {
  GoogleCalendarEvent,
  GoogleCalendarEventInput,
  GoogleCalendarEventRef,
  GoogleCalendarState,
} from '../../../shared/mexerica/google-calendar'
import type { Reading } from './calendarFreshness'

const readingsKey = (teamId: string) => [...agendasKey(teamId), 'events'] as const

const refreshAccounts = (teamId: string) =>
  queryClient.invalidateQueries({ queryKey: agendasKey(teamId), exact: true })

/** One window's answer, combined with the last good one kept for that same window and team. */
async function readWindow(teamId: string, from: string, to: string): Promise<Reading> {
  const startedAt = nextMoment()
  const fresh = await window.api.mexericaGoogleCalendarEvents(teamId, from, to)
  const kept = queryClient.getQueryData<Reading>([...readingsKey(teamId), from, to])
  const accounts = queryClient.getQueryData<GoogleCalendarState | null>(agendasKey(teamId))

  // An account that stopped working shows it in the list; reading that never reads events again.
  if (outdatesAccounts(fresh, accounts)) void refreshAccounts(teamId)

  const before = kept && (pruneReading(kept, accounts) ?? kept)

  return mergeReading(before, fresh, startedAt)
}

/** Drops what is kept, in every window, from accounts and links that are gone or need signing in. */
function pruneReadings(teamId: string, accounts: GoogleCalendarState) {
  for (const query of queryClient.getQueryCache().findAll({ queryKey: readingsKey(teamId) })) {
    const kept = query.state.data as Reading | undefined
    const next = kept && pruneReading(kept, accounts)

    // setState keeps a failed read failed; writing the data would report it as answered.
    if (next) query.setState({ data: next })
  }
}

/**
 * Reads the events once more for a calendar the list still does not have after answering: the
 * answer may be from before the account was removed.
 */
function useReadAgainOnce(
  outside: readonly string[],
  listedAt: number,
  answeredAt: number,
  read: () => unknown,
) {
  const done = useRef(new Set<string>())

  useEffect(() => {
    if (listedAt < answeredAt) return
    const again = outside.filter((key) => !done.current.has(key))

    if (!again.length) return
    for (const key of again) done.current.add(key)
    void read()
  }, [outside, listedAt, answeredAt, read])
}

/** The events of the days on screen; nothing on a server from before calendars. */
export function useGoogleCalendarLayer(teamId: string, userId: string, days: readonly Date[]) {
  const accounts = useAgendas(teamId)
  const state = accounts.data
  const saves = useSaves({ teamId, userId })
  const span = useMemo(() => googleWindow(days), [days])
  const enabled = hasCalendars(state) && span !== null
  const query = useQuery(
    {
      queryKey: [...readingsKey(teamId), span?.from ?? '', span?.to ?? ''],
      queryFn: () => readWindow(teamId, span?.from ?? '', span?.to ?? ''),
      enabled,
      refetchInterval: 5 * 60_000,
      placeholderData: (previous, last) => (last?.queryKey[1] === teamId ? previous : undefined),
    },
    queryClient,
  )

  useEffect(() => {
    if (query.error) toast.apiError(t('Could not load your calendars'), query.error)
  }, [query.error])

  useEffect(() => {
    if (state) pruneReadings(teamId, state)
  }, [teamId, state])

  const { data, isPlaceholderData, isPending, isFetching, isError, isPaused } = query
  const view = useMemo(
    () =>
      viewReading(isPlaceholderData ? undefined : data, state, {
        waiting: !isPaused && (isPending || isFetching || isPlaceholderData),
        failed: isError || isPaused,
      }),
    [data, state, isPlaceholderData, isPending, isFetching, isError, isPaused],
  )
  // Another window of this team stays on the grid while this one is read, marked as being read.
  const read = isPlaceholderData ? (data?.events ?? NONE.events) : view.events
  // Changes go on top, and only of accounts the list has now.
  const events = useMemo(
    () => shownEvents(withSaves({ events: read, sources: view.sources }, saves), state),
    [read, view.sources, saves, state],
  )

  useEffect(() => {
    // Another window's answer, kept on screen meanwhile, says nothing about this one.
    if (data && !isPlaceholderData) saveStore.observe({ teamId, userId }, data, span ?? undefined)
  }, [teamId, userId, data, isPlaceholderData, span])

  useEffect(() => {
    if (!state) return
    const active = state.accounts.filter(({ status }) => status === 'active').map(({ id }) => id)

    saveStore.keepAccounts({ teamId, userId }, new Set(active))
  }, [teamId, userId, state])

  const outside = enabled ? view.outside : NONE.outside
  // No list at all, or one that lacks a calendar the answer names (a server from before calendars
  // answers null). A failed list stays so while it is read again.
  const incomplete = state === undefined || outside.length > 0
  const listFailed =
    state === undefined
      ? accounts.errorUpdateCount > 0 || accounts.isPaused
      : accounts.isError || accounts.isPaused
  const unlisted = incomplete && listFailed

  useReadAgainOnce(
    accounts.isError ? NONE.outside : outside,
    accounts.dataUpdatedAt,
    query.dataUpdatedAt,
    query.refetch,
  )

  async function retry() {
    if (unlisted) await accounts.refetch()
    else await Promise.all([query.refetch(), refreshAccounts(teamId)])
  }

  return {
    available: enabled,
    state: state ?? null,
    events: enabled ? events : NONE.events,
    sources: enabled ? view.sources : NONE.sources,
    retry,
    retrying: unlisted ? accounts.isFetching : isFetching,
    unlisted,
    listing: incomplete && !unlisted,
    answeredAt: query.dataUpdatedAt,
    scope: `${teamId}:${span?.from ?? ''}:${span?.to ?? ''}`,
  }
}

const NONE: ReturnType<typeof viewReading> = { events: [], sources: [], outside: [] }

/**
 * Each calendar's state for the filters, and the notice over the grid: the calendars on screen
 * whose events may be missing. `notShown` is a view or a filter with no calendar in it.
 */
export function calendarReadings(
  layer: ReturnType<typeof useGoogleCalendarLayer>,
  now: Date,
  notShown: boolean,
  hidden: ReadonlySet<string>,
) {
  const { retry, retrying, answeredAt, unlisted, listing, scope } = layer
  const at = Math.max(now.getTime(), answeredAt)
  const sources = aged(layer.sources, at, answeredAt)

  return {
    // The screen's clock moves once a minute; an answer can be newer than it.
    freshness: {
      freshness: new Map(sources.map((source) => [freshKey(source), source])),
      now: new Date(at),
    },
    notice: {
      unlisted: unlisted && !notShown,
      listing: listing && !notShown,
      sources: notShown
        ? []
        : sources.filter((source) => source.state !== 'complete' && !hidden.has(freshKey(source))),
      onRetry: retry,
      retrying,
      scope,
    },
  }
}

const refresh = (teamId: string) => queryClient.invalidateQueries({ queryKey: agendasKey(teamId) })

export const eventRef = (event: GoogleCalendarEvent): GoogleCalendarEventRef => ({
  accountId: event.accountId ?? '',
  calendarId: event.calendarId ?? '',
  eventId: event.id,
})

/** Creating and removing the person's own Google events (changes go through the save store). */
export function useGoogleEventChanges(teamId: string) {
  const save = useMutation(
    {
      mutationFn: ({
        ref,
        input,
      }: {
        ref: GoogleCalendarEventRef
        input: GoogleCalendarEventInput
      }) => window.api.mexericaGoogleCalendarCreateEvent(teamId, ref, input),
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
