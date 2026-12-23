import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useId } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { kindLabel } from './kindLabel'
import { allowAction, permissionsQuery } from './permissions'

import type { AutomationOffer } from './automationAction'

/** On a rehearsal's card: allows this folder or site in this automation from now on, then this step. */
export function AlwaysInAutomation({
  teamId,
  offer: { triggerId, kind, target },
  disabled,
  onAllowed,
}: {
  teamId: string
  offer: AutomationOffer
  disabled?: boolean
  onAllowed: () => void
}) {
  const client = useQueryClient()
  const covers = useId()
  const allow = useMutation({
    mutationFn: () => allowAction(teamId, triggerId, { kind, target }),
    onSuccess: (next) => {
      client.setQueryData(permissionsQuery(teamId, triggerId).queryKey, next)
      onAllowed()
    },
    onError: (error) => toast.apiError(t('Could not allow it. Try again.'), error),
  })

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        disabled={disabled || allow.isPending}
        aria-describedby={covers}
        onClick={() => allow.mutate()}
      >
        {t('Always in this automation')}
      </Button>
      <p id={covers} className="order-last basis-full break-all text-xs leading-5 text-secondary">
        {t('What “Always” covers:')} {kindLabel(kind)} · <bdi dir="ltr">{target}</bdi>
      </p>
    </>
  )
}
