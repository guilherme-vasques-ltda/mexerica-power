// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMutation } from '@tanstack/react-query'

import { api } from '../../api'
import { parseAtlasError } from '../../api/errors'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { setupRequestError } from './contract'
import { refreshCatalog } from './use-catalog'

import type { SetupRequestError } from './contract'

function setupRequestMessage(reason: SetupRequestError) {
  switch (reason) {
    case 'limit':
      return t('You reached the limit of setup requests.')
    case 'not_needed':
      return t('This service no longer needs setup. Refresh the list.')
    case 'unavailable':
      return t('Setup requests are not available on this server.')
    case 'failed':
      return t('The request could not be sent. Try again.')
  }
}

function showSetupRequestError(reason: SetupRequestError) {
  toast.error(t('Could not send the request'), setupRequestMessage(reason))
}

export function useRequestCatalogSetup(teamId: string) {
  return useMutation(
    {
      mutationFn: ({ toolkit }: { toolkit: string; name: string }) =>
        api.atlasRequestCatalogSetup(teamId, toolkit),
      onSuccess: (_result, { name }) => {
        toast.success(t('Setup requested for {name}', { name }))

        return refreshCatalog(teamId)
      },
      onError: (err) => {
        showSetupRequestError(setupRequestError(parseAtlasError(err).code))
      },
    },
    queryClient,
  )
}
