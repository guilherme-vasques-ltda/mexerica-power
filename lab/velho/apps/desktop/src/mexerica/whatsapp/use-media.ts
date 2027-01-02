import { useMutation } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { toast } from '../../components/ui/toast'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { size } from '../files/labels'
import { useBotListing } from '../files/use-bot-files'

import { mediaFiles, removeInTurns } from './media'
import { waText } from './texts'

/** The bot's saved WhatsApp media, newest first; the list is read again after each removal. */
export function useWhatsappMedia(teamId: string, bot: string) {
  const listing = useBotListing(teamId, bot, 'whatsapp')

  return { ...listing, files: mediaFiles(listing.data?.files ?? []) }
}

const IDLE: MediaShown = { state: 'idle' }

/** At most this many media are read at once; the others wait their turn. */
const READS_AT_ONCE = 4
let reading = 0
const waiting: (() => void)[] = []

async function inTurn<T>(read: () => Promise<T>): Promise<T> {
  if (reading < READS_AT_ONCE) reading++
  else await new Promise<void>((resolve) => waiting.push(resolve))
  try {
    return await read()
  } finally {
    const next = waiting.shift()

    if (next) next()
    else reading--
  }
}

export type MediaShown =
  | { state: 'idle' | 'loading' | 'too_big' }
  | { state: 'ready'; url: string }
  | { state: 'failed'; error: unknown }

/**
 * A media's bytes from the bot's storage as a link for an img, audio or video tag, read only
 * once `wanted` and let go when the media leaves the screen. The bytes are given `type`,
 * whatever the store says.
 */
export function useMediaUrl(
  teamId: string,
  bot: string,
  fileId: string,
  type: string | null,
  wanted: boolean,
) {
  const [shown, setShown] = useState<MediaShown>(IDLE)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!wanted || !type) return
    let active = true
    let made: string | undefined

    void Promise.resolve()
      .then(() => {
        if (active) setShown({ state: 'loading' })

        return inTurn(() =>
          active ? window.api.mexericaBotStorageBytes(teamId, bot, fileId) : Promise.resolve(null),
        )
      })
      .then(
        (bytes) => {
          if (!active) return
          if (!bytes) return setShown({ state: 'too_big' })
          made = URL.createObjectURL(new Blob([bytes as BlobPart], { type }))
          setShown({ state: 'ready', url: made })
        },
        (error: unknown) => {
          if (active) setShown({ state: 'failed', error })
        },
      )

    return () => {
      active = false
      if (made) URL.revokeObjectURL(made)
      setShown(IDLE)
    }
  }, [teamId, bot, fileId, type, wanted, attempt])

  // A media let go shows as never read, never with the link it had.
  return { shown: wanted && type ? shown : IDLE, retry: () => setAttempt((n) => n + 1) }
}

/**
 * Removes the chosen media from the bot's storage for good, in turns the server takes; the
 * media list, the conversations and the quota are read again afterwards.
 */
export function useRemoveMedia(teamId: string, bot: string) {
  return useMutation(
    {
      mutationFn: (fileIds: string[]) =>
        removeInTurns(fileIds, (batch) =>
          window.api.mexericaBotStorage(teamId, bot, {
            kind: 'removeWhatsappMedia',
            fileIds: batch,
          }),
        ),
      onSuccess: ({ removed, failed, freedBytes, error }) => {
        if (removed.length)
          toast.success(waText.mediaRemovedCount(removed.length, size(freedBytes)))
        if (error) toast.apiError(waText.mediaNotRemoved(failed.length), error)
        else if (failed.length) toast.error(waText.mediaNotRemoved(failed.length))
      },
      onError: (err) => toast.apiError(waText.mediaRemoveFailed(), err),
      onSettled: () =>
        Promise.all([
          queryClient.invalidateQueries({
            queryKey: [...queryKeys.team(teamId), 'mexerica-files', bot],
          }),
          queryClient.invalidateQueries({
            queryKey: [...queryKeys.team(teamId), 'mexerica-whatsapp', bot],
          }),
          queryClient.invalidateQueries({
            predicate: ({ queryKey }) => queryKey[2] === 'mexerica-storage-quota',
          }),
        ]),
    },
    queryClient,
  )
}
