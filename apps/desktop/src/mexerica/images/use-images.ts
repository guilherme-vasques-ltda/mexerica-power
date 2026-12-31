import { useMutation, useQuery } from '@tanstack/react-query'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { parseImageOffer, parseImageOrder, parseImageState } from './contract'
import { imageProblem } from './problems'

import type { ImageOffer, ImageOrder, ImageOrderState, ImageState } from './contract'
import type { ImageOp } from './window-api'
import type { KeyVault } from '../voice/use-voice'

export const imagesKey = (userId: string) => ['user', userId, 'mexerica-images'] as const
export const imageStateKey = (userId: string) => [...imagesKey(userId), 'state'] as const
export const imageOrderKey = (userId: string, orderId: string) =>
  [...imagesKey(userId), 'order', orderId] as const

/** How often a card that is not over asks again; one that is over never does. */
const ASK_EVERY_MS: Partial<Record<ImageOrderState, number>> = {
  waiting: 30_000,
  sending: 2000,
  running: 2000,
}

/** Null while loading and on a server without images: nothing about them is shown. */
export function useImageOffer(userId: string): ImageOffer | null {
  return (
    useQuery(
      {
        queryKey: [...imagesKey(userId), 'offer'],
        queryFn: async () => parseImageOffer(await window.api.mexericaImages({ kind: 'offer' })),
        enabled: Boolean(userId),
        staleTime: 5 * 60 * 1000,
      },
      queryClient,
    ).data ?? null
  )
}

const readState = async () => parseImageState(await window.api.mexericaImages({ kind: 'state' }))

export function useImageState(userId: string, enabled: boolean) {
  return useQuery(
    { queryKey: imageStateKey(userId), queryFn: readState, enabled: enabled && Boolean(userId) },
    queryClient,
  )
}

/** Asks for one change and shows the state the server answered with. */
export async function change(userId: string, op: ImageOp): Promise<ImageState> {
  const state = parseImageState(await window.api.mexericaImages(op))

  queryClient.setQueryData(imageStateKey(userId), state)

  return state
}

/** Lets a Bot create images, or stops it. */
export function useImageBotChange(userId: string) {
  return useMutation(
    {
      mutationFn: (bot: { botId: string; allowed: boolean }) =>
        change(userId, { kind: 'bot', ...bot }),
      networkMode: 'always',
      onError: (err) =>
        toast.apiError(t('Could not change image creation'), err, {
          safeDescription: imageProblem,
        }),
      onSettled: () => queryClient.invalidateQueries({ queryKey: imageStateKey(userId) }),
    },
    queryClient,
  )
}

/** The fal.ai key, kept by the server apart from the voice keys and shown by the same row. */
export function imageVault(userId: string): KeyVault<'fal'> {
  const saved = async (op: ImageOp) => {
    const { key } = await change(userId, op)

    if (!key) throw new Error('Unexpected images answer')

    return key
  }

  return {
    queryKey: imagesKey,
    list: async () => {
      const { key } = await readState()

      return key ? [key] : []
    },
    save: (_service, key) => saved({ kind: 'saveKey', key }),
    test: () => saved({ kind: 'testKey' }),
    remove: async () => {
      await change(userId, { kind: 'removeKey' })
    },
    failed: () => t('Could not update the fal.ai key'),
    problem: imageProblem,
  }
}

/** Null when the server has no such request for this person: the card shows nothing. */
export function useImageOrder(userId: string, orderId: string, enabled: boolean) {
  return useQuery(
    {
      queryKey: imageOrderKey(userId, orderId),
      queryFn: async (): Promise<ImageOrder | null> => {
        const answer = await window.api.mexericaImages({ kind: 'order', orderId })

        return answer === null ? null : parseImageOrder(answer)
      },
      enabled: enabled && Boolean(userId),
      refetchInterval: ({ state: { data } }) => (data && ASK_EVERY_MS[data.state]) ?? false,
    },
    queryClient,
  )
}

/** The person's yes to exactly what the card shows, or their no. */
export function useImageDecision(userId: string, order: ImageOrder) {
  const queryKey = imageOrderKey(userId, order.id)

  return useMutation(
    {
      mutationFn: async (decision: 'confirm' | 'cancel') =>
        parseImageOrder(
          await window.api.mexericaImages(
            decision === 'confirm'
              ? { kind: 'confirm', orderId: order.id, digest: order.digest }
              : { kind: 'cancel', orderId: order.id },
          ),
        ),
      networkMode: 'always',
      // An answer to a question asked before the decision would put the card back.
      onMutate: () => queryClient.cancelQueries({ queryKey }),
      onSuccess: (decided) => queryClient.setQueryData(queryKey, decided),
      onError: (err) => {
        toast.apiError(t('Could not update this image request'), err, {
          safeDescription: imageProblem,
        })
        void queryClient.invalidateQueries({ queryKey })
      },
    },
    queryClient,
  )
}
