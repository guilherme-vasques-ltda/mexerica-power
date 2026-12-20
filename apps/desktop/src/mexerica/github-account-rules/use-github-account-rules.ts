import { useMutation, useQuery } from '@tanstack/react-query'

import { api } from '../../api'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { githubAccountRulesWriteError } from './contract'

import type { GithubAccountRulesView, GithubAccountRules } from './contract'

export const githubAccountRulesKey = (teamId: string) =>
  [...queryKeys.team(teamId), 'github-account-rules'] as const

export function useGithubAccountRules(teamId: string) {
  return useQuery(
    {
      queryKey: githubAccountRulesKey(teamId),
      queryFn: () => api.atlasGithubAccountRules(teamId),
      enabled: teamId !== '',
    },
    queryClient,
  )
}

export function useSaveGithubAccountRules(teamId: string) {
  return useMutation(
    {
      mutationFn: (input: GithubAccountRules) => api.atlasWriteGithubAccountRules(teamId, input),
      onSuccess: (view) => {
        if (view) queryClient.setQueryData(githubAccountRulesKey(teamId), view)
      },
      onError: (err) => {
        const reason = githubAccountRulesWriteError(err)
        const title = t('Could not save GitHub account rules')

        if (reason === 'conflict') {
          toast.error(title, t('These rules changed in the meantime. Try again.'))
        } else if (reason === 'unknown') {
          toast.error(
            title,
            t('One of these accounts is not connected for you in this team. Pick another account.'),
          )
        } else if (reason === 'invalid') {
          toast.error(title, t('Check the owner or repository name and try again.'))
        } else {
          toast.apiError(title, err)
        }
      },
      onSettled: () => queryClient.invalidateQueries({ queryKey: githubAccountRulesKey(teamId) }),
    },
    queryClient,
  )
}

export type { GithubAccountRulesView }
