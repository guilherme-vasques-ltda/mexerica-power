import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { waText } from './texts'

import type { WhatsappOp } from './client'
import type { PairingEvent, WhatsappNumber } from './contract'

const CAPABILITIES_MS = 5 * 60 * 1000
const PENDING_MS = 10_000
const PAIRING_RESTARTS = 3

/** How often an open Conversations screen reads again; a hidden window does not. */
export const CONVERSATIONS_MS = 15_000
/** The server keeps a picture for hours; asking again now and then catches a new one. */
const PICTURE_MS = 30 * 60 * 1000

export const whatsappKey = (teamId: string, bot: string) =>
  [...queryKeys.team(teamId), 'mexerica-whatsapp', bot] as const

/** The server's WhatsApp offer; null (no screen at all) until it announces one. */
export function useWhatsappCapabilities() {
  const user = useCurrentUser()

  return (
    useQuery(
      {
        queryKey: ['user', user?.id, 'mexerica-whatsapp-capabilities'] as const,
        queryFn: () => window.api.mexericaWhatsappCapabilities(),
        staleTime: CAPABILITIES_MS,
        refetchInterval: CAPABILITIES_MS,
        retry: false,
        enabled: Boolean(user?.id),
      },
      queryClient,
    ).data ?? null
  )
}

export function useWhatsappNumber(teamId: string, bot: string, enabled: boolean) {
  return useQuery(
    {
      queryKey: [...whatsappKey(teamId, bot), 'number'] as const,
      queryFn: () => window.api.mexericaWhatsapp(teamId, bot, { kind: 'number' }),
      enabled,
      refetchInterval: 60_000,
    },
    queryClient,
  )
}

export function useBotTranscription(teamId: string, bot: string, enabled: boolean) {
  return useQuery(
    {
      queryKey: [...whatsappKey(teamId, bot), 'transcription'] as const,
      queryFn: () => window.api.mexericaWhatsapp(teamId, bot, { kind: 'transcription' }),
      enabled,
      retry: false,
      // A 202 answer is not confirmed yet: read again until the bridge has it.
      refetchInterval: (query) => (query.state.data?.pending ? PENDING_MS : false),
    },
    queryClient,
  )
}

/** Any change to the bot's number; the answer replaces what is on screen, then it reads again. */
export function useWhatsappChange(teamId: string, bot: string) {
  return useMutation(
    {
      mutationFn: (op: WhatsappOp) => window.api.mexericaWhatsapp(teamId, bot, op),
      onSuccess: (answer, op) => {
        if (op.kind === 'transcription' || op.kind === 'setTranscription')
          queryClient.setQueryData([...whatsappKey(teamId, bot), 'transcription'], answer)
        else if (op.kind === 'disconnect') {
          const { number, result } = answer as { number: WhatsappNumber; result: string }

          queryClient.setQueryData([...whatsappKey(teamId, bot), 'number'], number)
          toast.success(waText.disconnected())
          if (result === 'stopped' || result === 'forgotten') toast.info(waText.removeOnPhone())
          if (result === 'content-left')
            toast.info(waText.contentLeft(), undefined, { timeoutMs: 0 })
        } else if (
          !['pairCode', 'contacts', 'markContact', 'messages', 'readContact'].includes(op.kind)
        )
          queryClient.setQueryData([...whatsappKey(teamId, bot), 'number'], answer)
      },
      onError: (err, op) =>
        toast.apiError(
          op.kind === 'pair' || op.kind === 'pairCode'
            ? waText.linkFailed()
            : waText.changeFailed(),
          err,
        ),
      onSettled: (answer, _err, op) => {
        // Reading at once would drop `pending`; the transcription query reads again on its own.
        const pending =
          op.kind === 'setTranscription' && (answer as { pending?: boolean } | undefined)?.pending

        return queryClient.invalidateQueries({
          queryKey: whatsappKey(teamId, bot),
          predicate: (query) => !pending || query.queryKey.at(-1) !== 'transcription',
        })
      },
    },
    queryClient,
  )
}

/**
 * The bot's contacts, a page at a time; null pages mean a server without the routes. `live`
 * reads again every few seconds while the Conversations screen is open.
 */
export function useWhatsappContacts(teamId: string, bot: string, live = false) {
  return useInfiniteQuery(
    {
      queryKey: [...whatsappKey(teamId, bot), 'contacts'] as const,
      queryFn: ({ pageParam }) =>
        window.api.mexericaWhatsapp(teamId, bot, { kind: 'contacts', cursor: pageParam }),
      initialPageParam: undefined as string | undefined,
      getNextPageParam: (page) => page?.next ?? undefined,
      retry: false,
      refetchInterval: live ? CONVERSATIONS_MS : false,
    },
    queryClient,
  )
}

/** One conversation, newest page first, read again while it is open; kept in memory only. */
export function useWhatsappMessages(teamId: string, bot: string, contactId: string) {
  return useInfiniteQuery(
    {
      queryKey: [...whatsappKey(teamId, bot), 'messages', contactId] as const,
      queryFn: ({ pageParam }) =>
        window.api.mexericaWhatsapp(teamId, bot, {
          kind: 'messages',
          contactId,
          cursor: pageParam,
        }),
      initialPageParam: undefined as string | undefined,
      getNextPageParam: (page) => page?.next ?? undefined,
      retry: false,
      refetchInterval: CONVERSATIONS_MS,
      gcTime: 0,
    },
    queryClient,
  )
}

/** A contact's profile picture as a data URL, kept only in memory; null shows the initials. */
export function useContactPicture(teamId: string, bot: string, contactId: string) {
  const pictures = useWhatsappCapabilities()?.pictures === true

  return (
    useQuery(
      {
        queryKey: [...whatsappKey(teamId, bot), 'picture', contactId] as const,
        queryFn: () => window.api.mexericaWhatsapp(teamId, bot, { kind: 'picture', contactId }),
        enabled: pictures,
        staleTime: PICTURE_MS,
        refetchInterval: PICTURE_MS,
        retry: false,
      },
      queryClient,
    ).data ?? null
  )
}

/** Marks a conversation read once it is opened; a failure only leaves the count as it was. */
export function useReadContact(teamId: string, bot: string) {
  return useMutation(
    {
      mutationFn: (contactId: string) =>
        window.api.mexericaWhatsapp(teamId, bot, { kind: 'readContact', contactId }),
      onSettled: () =>
        queryClient.invalidateQueries({ queryKey: [...whatsappKey(teamId, bot), 'contacts'] }),
    },
    queryClient,
  )
}

/** Marks or unmarks one contact; only a marked one may wake the bot. */
export function useMarkContact(teamId: string, bot: string) {
  return useMutation(
    {
      mutationFn: (op: { contactId: string; marked: boolean }) =>
        window.api.mexericaWhatsapp(teamId, bot, { kind: 'markContact', ...op }),
      onError: (err) => toast.apiError(waText.changeFailed(), err),
      onSettled: () =>
        queryClient.invalidateQueries({ queryKey: [...whatsappKey(teamId, bot), 'contacts'] }),
    },
    queryClient,
  )
}

/** The QR of an open pairing, followed while `open`; the stream ends when linking ends. */
export function usePairingQr(teamId: string, bot: string, open: boolean) {
  const [qr, setQr] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    let restarts = 0
    const stop = window.api.onMexericaWhatsappPairing(({ botId, event }) => {
      if (botId !== bot) return
      if (event.type === 'qr') setQr(event.qr)
      else ended(event)
    })
    const ended = (event: PairingEvent) => {
      if (event.type === 'state' && event.state === 'pairing') return
      setQr(null)
      void queryClient.invalidateQueries({ queryKey: whatsappKey(teamId, bot) })
      // A stream dropped mid-pairing: follow it again while the screen still waits for a QR.
      if (event.type === 'closed' && restarts++ < PAIRING_RESTARTS)
        void window.api.mexericaWhatsappPairStart(teamId, bot)
    }

    void window.api.mexericaWhatsappPairStart(teamId, bot)

    return () => {
      stop()
      setQr(null)
      void window.api.mexericaWhatsappPairStop(bot)
    }
  }, [teamId, bot, open])

  return qr
}

export function useWhatsappDrafts(teamId: string, bot: string, contactId: string) {
  return useQuery(
    {
      queryKey: [...whatsappKey(teamId, bot), 'drafts', contactId],
      queryFn: () => window.api.mexericaWhatsapp(teamId, bot, { kind: 'drafts', contactId }),
      gcTime: 0,
      refetchInterval: CONVERSATIONS_MS,
      retry: false,
    },
    queryClient,
  )
}
