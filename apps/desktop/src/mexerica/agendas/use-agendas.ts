import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'

import { feedError, googleCalendarError } from '../../../shared/mexerica/google-calendar'
import { isNetworkError, parseAtlasError } from '../../api/errors'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { feedErrorText, googleCalendarErrorText } from './copy'

import type {
  GoogleCalendarAccount,
  GoogleCalendarAccountChange,
  GoogleCalendarReturn,
} from '../../../shared/mexerica/google-calendar'

export const agendasKey = (teamId: string) =>
  [...queryKeys.team(teamId), 'google-calendar'] as const

const refresh = (teamId: string) => queryClient.invalidateQueries({ queryKey: agendasKey(teamId) })

/**
 * A change that did not go through always says so; the server's own reason wins. The changes run
 * with the Wi-Fi off too, so the person hears it then instead of the change waiting in silence.
 */
const calendarFailed = (title: string, err: unknown) =>
  toast.apiError(title, err, {
    fallback: isNetworkError(err)
      ? t('Check your connection and try again.')
      : t('Try again in a moment.'),
  })

/** The person's calendars; null on a server from before them, which hides the screen. */
export function useAgendas(teamId: string) {
  return useQuery(
    {
      queryKey: agendasKey(teamId),
      queryFn: () => window.api.mexericaGoogleCalendarList(teamId),
      enabled: teamId !== '',
      staleTime: 60 * 1000,
    },
    queryClient,
  )
}

/** One Google account's calendars, read when the person opens the account. */
export function useAccountCalendars(teamId: string, accountId: string, enabled: boolean) {
  return useQuery(
    {
      queryKey: [...agendasKey(teamId), 'calendars', accountId],
      queryFn: () => window.api.mexericaGoogleCalendarCalendars(teamId, accountId),
      enabled,
      staleTime: 60 * 1000,
    },
    queryClient,
  )
}

/** Opens Google's sign-in in the system browser. */
export function useStartGoogleCalendar(teamId: string) {
  return useMutation(
    {
      networkMode: 'always',
      mutationFn: () => window.api.mexericaGoogleCalendarStart(teamId),
      onError: (err) => calendarFailed(t('Could not start the sign-in'), err),
    },
    queryClient,
  )
}

export function useStartCalendarAgent(teamId: string) {
  return useMutation(
    {
      networkMode: 'always',
      mutationFn: (id: string) => window.api.mexericaGoogleCalendarAgentStart(teamId, id),
      onError: (err) => calendarFailed(t('Could not start the sign-in'), err),
      onSettled: () => refresh(teamId),
    },
    queryClient,
  )
}

export function useDisconnectCalendarAgent(teamId: string) {
  return useMutation(
    {
      networkMode: 'always',
      mutationFn: ({ id }: { id: string; pending: boolean }) =>
        window.api.mexericaGoogleCalendarAgentDisconnect(teamId, id),
      onSuccess: ({ revoked }, { pending }) => {
        if (revoked)
          toast.success(t('Calendar access for Bots'), pending ? t('Cancelled') : t('Disconnected'))
        else {
          toast.error(
            t('Calendar access for Bots'),
            t(
              'Google did not confirm the access was removed. You can also remove it at myaccount.google.com/permissions.',
            ),
          )
        }
      },
      onError: (err) => calendarFailed(t('Could not disconnect'), err),
      onSettled: () => refresh(teamId),
    },
    queryClient,
  )
}

/** Disconnects; when Google did not confirm, says where to remove the access too. */
export function useDisconnectGoogleCalendar(teamId: string) {
  return useMutation(
    {
      networkMode: 'always',
      mutationFn: (account: GoogleCalendarAccount) =>
        window.api.mexericaGoogleCalendarDisconnect(teamId, account.id),
      onSuccess: ({ revoked }, account) => {
        if (revoked) toast.success(t('{email} disconnected', { email: account.email }))
        else {
          toast.error(
            t('{email} disconnected here', { email: account.email }),
            t(
              'Google did not confirm the access was removed. You can also remove it at myaccount.google.com/permissions.',
            ),
          )
        }
      },
      onError: (err) => calendarFailed(t('Could not disconnect'), err),
      onSettled: () => refresh(teamId),
    },
    queryClient,
  )
}

export function useUpdateGoogleCalendarAccount(teamId: string) {
  return useMutation(
    {
      networkMode: 'always',
      mutationFn: ({ id, change }: { id: string; change: GoogleCalendarAccountChange }) =>
        window.api.mexericaGoogleCalendarUpdateAccount(teamId, id, change),
      // The name field itself says that a rename failed.
      onError: (err, { change }) => {
        if (change.label === undefined) calendarFailed(t('Could not save'), err)
      },
      onSettled: () => refresh(teamId),
    },
    queryClient,
  )
}

function feedFailed(err: unknown) {
  const { code } = parseAtlasError(err)
  const reason = feedError(code)

  if (reason === 'failed') calendarFailed(t('Could not add the calendar link'), err)
  else toast.error(t('Could not add the calendar link'), feedErrorText(reason))
}

export function useAddFeed(teamId: string) {
  return useMutation(
    {
      networkMode: 'always',
      mutationFn: (feed: { name: string; url: string }) =>
        window.api.mexericaGoogleCalendarAddFeed(teamId, feed),
      onError: feedFailed,
      onSettled: () => refresh(teamId),
    },
    queryClient,
  )
}

export function useRenameFeed(teamId: string) {
  return useMutation(
    {
      networkMode: 'always',
      mutationFn: ({ id, name }: { id: string; name: string }) =>
        window.api.mexericaGoogleCalendarRenameFeed(teamId, id, name),
      onError: (err) => calendarFailed(t('Could not rename'), err),
      onSettled: () => refresh(teamId),
    },
    queryClient,
  )
}

export function useRemoveFeed(teamId: string) {
  return useMutation(
    {
      networkMode: 'always',
      mutationFn: (id: string) => window.api.mexericaGoogleCalendarRemoveFeed(teamId, id),
      onError: (err) => calendarFailed(t('Could not remove'), err),
      onSettled: () => refresh(teamId),
    },
    queryClient,
  )
}

/** What a finished Google sign-in shows; another team's return only refreshes its list. */
export function showGoogleCalendarReturn(teamId: string, result: GoogleCalendarReturn) {
  if (result.teamId !== undefined && result.teamId !== teamId) return
  if ('account' in result) {
    toast.success(t('{email} connected', { email: result.account.email }))

    return
  }
  toast.error(
    t('Could not connect Google Calendar'),
    googleCalendarErrorText(googleCalendarError(result.error)),
  )
}

/** Listens for the browser coming back; main already finished the sign-in. */
export function useGoogleCalendarReturn(teamId: string) {
  useEffect(() => {
    const stopCalendar = window.api.onGoogleCalendarDeepLink((result) => {
      if (result.teamId) void refresh(result.teamId)
      showGoogleCalendarReturn(teamId, result)
    })
    const stopAgent = window.api.onGoogleCalendarAgentDeepLink?.((result) => {
      void refresh(result.teamId)
      if (result.teamId !== teamId) return
      if ('authorized' in result) toast.success(t('Calendar access for Bots'), t('Connected'))
      else
        toast.error(
          t('Calendar access for Bots'),
          googleCalendarErrorText(googleCalendarError(result.error)),
        )
    })

    return () => {
      stopCalendar()
      stopAgent?.()
    }
  }, [teamId])
}
