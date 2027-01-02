import { useMemo } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'

import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { useBotTopicOf } from '../bot-topics/topicOf'
import { cachedSwitch } from '../cached-switch'
import { catalogStartRoute } from '../composio/contract'
import {
  useCatalogCapabilities,
  useCatalogConnections,
  useStartCatalogConnection,
} from '../composio/use-catalog'

import {
  cardsCompatibleWithOffer,
  parseBotPackage,
  parseInstalledBots,
  parsePackagesOffer,
  parseRoutineReviewOffer,
} from './contract'
import { catalogMessages, localizePackageCard, packageText } from './texts'

import type { PackageAnswer, PackageItem, PackageNote } from './contract'

const PATH = '/agent/mexerica-bot-packages'
const OFFER_MS = 5 * 60 * 1000

export const packageRoutineReview = cachedSwitch('mexerica.bot-packages.routine-review')

function bodyOf(answer: PackageAnswer): unknown {
  if (!answer.ok)
    throw Object.assign(new Error('Request failed'), { status: answer.status, code: answer.code })

  return answer.body
}
const request = async (method: string, path: string, body?: unknown) =>
  bodyOf(await window.api.mexericaBotPackagesRequest(method, `${PATH}${path}`, body))
const statusOf = (error: unknown) => (error as { status?: unknown } | null)?.status

const packagesKey = (teamId: string) =>
  [...queryKeys.team(teamId), 'mexerica-bot-packages'] as const

function usePackageCatalog() {
  const user = useCurrentUser()

  return useQuery(
    {
      queryKey: ['user', user?.id, 'mexerica-bot-packages'] as const,
      queryFn: async () => {
        const offered = await request('GET', '/capabilities').catch(() => undefined)
        const cards = parsePackagesOffer(offered)
          ? cardsCompatibleWithOffer(await window.api.mexericaBotPackages(), offered)
          : []

        return {
          cards,
          routineReview: parseRoutineReviewOffer(offered),
        }
      },
      staleTime: OFFER_MS,
      retry: false,
      enabled: Boolean(user?.id),
    },
    queryClient,
  ).data
}

/** The packages to offer: none until the server says it can take a complete one. */
export function useBotPackages() {
  const cards = usePackageCatalog()?.cards
  const messages = useQuery(
    {
      queryKey: ['mexerica-catalog-messages'],
      queryFn: catalogMessages,
      staleTime: Infinity,
    },
    queryClient,
  ).data

  // Nothing is offered until its text is ready, so the server's language never flashes.
  return useMemo(
    () => (messages ? (cards ?? []).map((card) => localizePackageCard(card, messages)) : []),
    [cards, messages],
  )
}
export const useRoutineReviewOffer = () => usePackageCatalog()?.routineReview === true

export function useInstalledPackages(teamId: string, enabled = true) {
  return useQuery(
    {
      queryKey: [...packagesKey(teamId), 'installed'],
      queryFn: async () =>
        parseInstalledBots(await request('GET', `/teams/${encodeURIComponent(teamId)}/installed`)),
      enabled,
      staleTime: 60 * 1000,
      retry: false,
    },
    queryClient,
  )
}

export const useInstalledBots = (teamId: string, packageId: string, enabled = true) =>
  useInstalledPackages(teamId, enabled).data?.filter((bot) => bot.packageId === packageId) ?? []

const NONE: PackageItem[] = []

/** The commands the package of this conversation's Bot brought, for the `/` menu, in its topics too; asks only about Bots that have one. */
export function usePackageCommands(teamId = '', conversation = '') {
  const own = useBotTopicOf(conversation || null) ?? conversation
  const offered = (usePackageCatalog()?.cards.length ?? 0) > 0
  const installed = useInstalledPackages(teamId, offered && teamId !== '')
  const has = installed.data?.some((entry) => entry.botId === own) ?? false

  return useBotPackage(teamId, own, has).data?.commands ?? NONE
}

export const refreshPackages = (teamId: string) =>
  queryClient.invalidateQueries({ queryKey: packagesKey(teamId) })

/** Null for a Bot that came from no package, and on an older server. */
export function useBotPackage(teamId: string, bot: string, enabled: boolean) {
  return useQuery(
    {
      queryKey: [...packagesKey(teamId), 'bot', bot],
      queryFn: async () => {
        try {
          return parseBotPackage(await request('GET', `/bots/${bot}`))
        } catch (error) {
          if (statusOf(error) === 404) return null
          throw error
        }
      },
      enabled,
      staleTime: 0,
      retry: false,
    },
    queryClient,
  )
}

export function useUpdateBotPackage(teamId: string) {
  return useMutation(
    {
      mutationFn: async ({ bot, packageId }: { bot: string; packageId: string }) =>
        bodyOf(await window.api.mexericaBotPackageUpdate(bot, packageId)) as {
          instructionsKept?: boolean
        },
      onSuccess: (result) =>
        toast.success(
          packageText.updated(),
          result.instructionsKept ? packageText.instructionsKept() : undefined,
        ),
      onError: () => toast.error(packageText.updateFailed()),
      onSettled: () => refreshPackages(teamId),
    },
    queryClient,
  )
}

export function useSaveNotes(teamId: string, bot: string) {
  return useMutation(
    {
      mutationFn: async (change: { revision: number; memories: PackageNote[] }) =>
        parseBotPackage(await request('PUT', `/bots/${bot}/memories`, change)),
      onSuccess: (saved) => queryClient.setQueryData([...packagesKey(teamId), 'bot', bot], saved),
      onError: (error) => {
        const elsewhere = statusOf(error) === 409

        toast.error(packageText.notesFailed(), elsewhere ? packageText.notesChanged() : undefined)
        if (elsewhere)
          void queryClient.invalidateQueries({ queryKey: [...packagesKey(teamId), 'bot', bot] })
      },
    },
    queryClient,
  )
}

/** The person's own connections and the existing way to add one; nothing is connected by itself. */
export function usePackageConnections(teamId: string) {
  const capabilities = useCatalogCapabilities(teamId)
  const connections = useCatalogConnections(teamId, capabilities?.connections === true)
  const start = useStartCatalogConnection(teamId)
  const canStart = (provider: string) =>
    capabilities?.connections === true && catalogStartRoute(provider, capabilities) === 'start'

  return {
    connected: (provider: string) =>
      Boolean(connections?.some((row) => row.toolkit === provider && row.status === 'active')),
    connect: (provider: string) =>
      canStart(provider) ? () => start.mutate({ toolkit: provider }) : undefined,
    busy: start.isPending,
  }
}
