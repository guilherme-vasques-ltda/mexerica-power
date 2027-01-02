import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useId } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { HomeError } from '../home/client'

import { AUTOMATION_CHANGED } from './automationAction'
import { kindLabel } from './kindLabel'
import { permissionFailed } from './permission-failed'
import { allowAction, permissionsQuery } from './permissions'

import type { AutomationOffer } from './automationAction'

/** On a rehearsal's card: allows this folder or site in this automation from now on, then this step. */
export function AlwaysInAutomation({
  teamId,
  offer: { triggerId, kind, target, basis },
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
    mutationFn: () => allowAction(teamId, triggerId, { kind, target, basis }),
    onSuccess: (next) => {
      client.setQueryData(permissionsQuery(teamId, triggerId).queryKey, next)
      onAllowed()
    },
    onError: (error) =>
      error instanceof HomeError && error.status === AUTOMATION_CHANGED
        ? toast.error(
            t(
              'This automation changed after the rehearsal started. Allow this step only once, or rehearse again.',
            ),
          )
        : permissionFailed(t('Could not allow it. Try again.'), error),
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
      <p
        id={covers}
        className="order-last min-w-0 basis-full wrap-anywhere text-xs leading-5 text-secondary"
      >
        {t('What “Always” covers:')} {kindLabel(kind)} · <bdi dir="ltr">{target}</bdi>
        {kind !== 'open_site' && <> · {t('Subfolders included')}</>}
      </p>
    </>
  )
}
