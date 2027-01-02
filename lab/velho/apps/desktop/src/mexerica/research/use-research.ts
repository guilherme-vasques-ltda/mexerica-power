import { useMutation, useQuery } from '@tanstack/react-query'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { parseResearchOffer, parseResearchState } from './contract'
import { researchProblem } from './problems'

import type { ResearchOffer, ResearchService, ResearchState } from './contract'
import type { ResearchOp } from './window-api'
import type { KeyVault } from '../voice/use-voice'

export const researchKey = (userId: string) => ['user', userId, 'mexerica-research'] as const
export const researchStateKey = (userId: string) => [...researchKey(userId), 'state'] as const

/** Null while loading and on a server without research: nothing about it is shown. */
export function useResearchOffer(userId: string): ResearchOffer | null {
  return (
    useQuery(
      {
        queryKey: [...researchKey(userId), 'offer'],
        queryFn: async () =>
          parseResearchOffer(await window.api.mexericaResearch({ kind: 'offer' })),
        enabled: Boolean(userId && typeof globalThis.window?.api?.mexericaResearch === 'function'),
        staleTime: 5 * 60 * 1000,
      },
      queryClient,
    ).data ?? null
  )
}

export function useResearchState(userId: string, enabled: boolean) {
  return useQuery(
    {
      queryKey: researchStateKey(userId),
      queryFn: async () => parseResearchState(await window.api.mexericaResearch({ kind: 'state' })),
      enabled: enabled && Boolean(userId),
    },
    queryClient,
  )
}

/** Asks for one change and shows the state the server answered with. */
async function change(userId: string, op: ResearchOp): Promise<ResearchState> {
  const state = parseResearchState(await window.api.mexericaResearch(op))

  queryClient.setQueryData(researchStateKey(userId), state)

  return state
}

/** Puts a service in use, or none; or lets a Bot into a service. */
export function useResearchChange(userId: string) {
  return useMutation(
    {
      mutationFn: (op: Extract<ResearchOp, { kind: 'active' | 'bot' }>) => change(userId, op),
      networkMode: 'always',
      onError: (err) =>
        toast.apiError(t('Could not change web research'), err, {
          safeDescription: researchProblem,
        }),
      onSettled: () => queryClient.invalidateQueries({ queryKey: researchKey(userId) }),
    },
    queryClient,
  )
}

/** The research keys, kept by the server apart from the voice keys and shown by the same row. */
export function researchVault(userId: string): KeyVault<ResearchService> {
  const saved = async (op: ResearchOp, service: ResearchService) => {
    const key = (await change(userId, op)).keys.find((one) => one.provider === service)

    if (!key) throw new Error('Unexpected research answer')

    return key
  }

  return {
    queryKey: researchKey,
    list: async () => parseResearchState(await window.api.mexericaResearch({ kind: 'state' })).keys,
    save: (service, key) => saved({ kind: 'saveKey', service, key }, service),
    test: (service) => saved({ kind: 'testKey', service }, service),
    remove: async (service) => {
      await change(userId, { kind: 'removeKey', service })
    },
    failed: () => t('Could not update the research key'),
    problem: researchProblem,
  }
}
