import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import {
  linearTaskAccounts,
  singleLinearTaskRequest,
  supportsLinearTask,
} from '../../../shared/mexerica/linear-task'
import { locale } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { useLinear } from './use-linear'

import type { LinearTaskConfirmInput } from '../../../shared/mexerica/linear-task'

export function useLinearTask(teamId: string, bindingId: string, identifier: string) {
  const { data: status, isPending: loading } = useLinear(teamId)
  const available = supportsLinearTask(status)
  const [runOnce] = useState(singleLinearTaskRequest)
  const preview = useMutation(
    {
      mutationFn: (accountId: string) =>
        window.api.mexericaLinearTaskPreview(teamId, { bindingId, identifier, accountId }),
      retry: false,
    },
    queryClient,
  )
  const confirm = useMutation(
    {
      mutationFn: (input: Omit<LinearTaskConfirmInput, 'locale'>) =>
        window.api.mexericaLinearTaskConfirm(teamId, { ...input, locale }),
      retry: false,
    },
    queryClient,
  )

  return {
    available,
    loading,
    accounts: linearTaskAccounts(status),
    checking: preview.isPending,
    sending: confirm.isPending,
    preview: (accountId: string) =>
      available && !confirm.isPending
        ? runOnce(() => preview.mutateAsync(accountId))
        : Promise.resolve(null),
    confirm: (input: Omit<LinearTaskConfirmInput, 'locale'>) =>
      available && !preview.isPending
        ? runOnce(() => confirm.mutateAsync(input))
        : Promise.resolve(null),
  }
}
