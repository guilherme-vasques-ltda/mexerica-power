import { useMutation, useQuery } from '@tanstack/react-query'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { VOICE_KEY_VAULT } from '../voice/use-voice'

import { parseOutsideCheckOffer, parseOutsideCheckState } from './contract'
import { outsideCheckProblem } from './problems'

import type { CheckProvider, OutsideCheckOffer, OutsideCheckState } from './contract'
import type { OutsideCheckOp } from './window-api'
import type { KeyVault } from '../voice/use-voice'

export const outsideCheckKey = (userId: string) =>
  ['user', userId, 'mexerica-outside-check'] as const
export const outsideCheckStateKey = (userId: string) =>
  [...outsideCheckKey(userId), 'state'] as const

/** Null while loading and on a server without the check: nothing about it is shown. */
export function useOutsideCheckOffer(userId: string): OutsideCheckOffer | null {
  return (
    useQuery(
      {
        queryKey: [...outsideCheckKey(userId), 'offer'],
        queryFn: async () =>
          parseOutsideCheckOffer(await window.api.mexericaOutsideCheck({ kind: 'offer' })),
        enabled: Boolean(userId),
        staleTime: 5 * 60 * 1000,
      },
      queryClient,
    ).data ?? null
  )
}

export function useOutsideCheckState(userId: string, enabled: boolean) {
  return useQuery(
    {
      queryKey: outsideCheckStateKey(userId),
      queryFn: async () =>
        parseOutsideCheckState(await window.api.mexericaOutsideCheck({ kind: 'state' })),
      enabled: enabled && Boolean(userId),
      // A key may have changed in Voice, or stopped working while a Bot read.
      refetchOnMount: 'always',
    },
    queryClient,
  )
}

/** Asks for one change and shows the state the server answered with. */
async function change(userId: string, op: OutsideCheckOp): Promise<OutsideCheckState> {
  const state = parseOutsideCheckState(await window.api.mexericaOutsideCheck(op))

  queryClient.setQueryData(outsideCheckStateKey(userId), state)

  return state
}

export function useOutsideCheckSwitch(userId: string) {
  return useMutation(
    {
      mutationFn: (enabled: boolean) => change(userId, { kind: 'enabled', enabled }),
      networkMode: 'always',
      onError: (err) =>
        toast.apiError(t('Could not change the hidden order check'), err, {
          safeDescription: outsideCheckProblem,
        }),
      onSettled: () => queryClient.invalidateQueries({ queryKey: outsideCheckKey(userId) }),
    },
    queryClient,
  )
}

/** The two keys, the same ones voice uses, shown by the same row. */
export function outsideCheckVault(userId: string): KeyVault<CheckProvider> {
  const saved = async (op: OutsideCheckOp, provider: CheckProvider) => {
    const key = (await change(userId, op)).keys.find((one) => one.provider === provider)

    if (!key) throw new Error('Unexpected outside check answer')

    return key
  }

  return {
    queryKey: (id) => [...outsideCheckKey(id), 'keys'],
    list: async () =>
      parseOutsideCheckState(await window.api.mexericaOutsideCheck({ kind: 'state' })).keys,
    save: (provider, key) => saved({ kind: 'saveKey', provider, key }, provider),
    test: (provider) => saved({ kind: 'testKey', provider }, provider),
    remove: async (provider) => {
      await change(userId, { kind: 'removeKey', provider })
    },
    failed: () => t('Could not update the key'),
    problem: outsideCheckProblem,
    dependents: () => queryClient.invalidateQueries({ queryKey: VOICE_KEY_VAULT.queryKey(userId) }),
  }
}
