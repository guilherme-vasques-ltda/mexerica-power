import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { createCloudBase, useCloudWorkStatus } from './cloud-work'

import type { ReactNode } from 'react'

/** Add computer's base computer: offered once, to who has the cloud and no base yet. */
export function useCloudBaseChoice(teamId: string, onDone: () => void) {
  const { data } = useCloudWorkStatus(teamId)
  const [chosen, setChosen] = useState(false)
  const [busy, setBusy] = useState(false)
  const availability = data?.availability
  const offered =
    availability !== undefined &&
    !availability.base &&
    (availability.available || ['no_hours', 'busy'].includes(availability.reason))
  const create = async () => {
    setBusy(true)
    try {
      await createCloudBase(teamId, t('Base computer'))
      onDone()
    } catch (error) {
      toast.apiError(t('Could not create the base computer'), error)
      setBusy(false)
    }
  }
  const action: ReactNode = offered && chosen && (
    <Button size="sm" disabled={busy || !availability.available} onClick={() => void create()}>
      {t('Create base computer')}
    </Button>
  )

  return { offered, chosen, choose: () => setChosen(true), availability, action }
}
