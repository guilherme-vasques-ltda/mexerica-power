// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useRef, useState } from 'react'

import { api } from '../../api'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { boxCreateSize, boxQuota, nextBoxName } from './boxCreatePresentation'
import { boxPaywall } from './boxPaywallStore'
import { boxSizeChoices } from './boxPresentation'
import { useBoxAvailable } from './useAgentDevices'
import { useBoxAccessChoice } from './useBoxAccessChoice'
import { useBoxAccount } from './useInstaboxAccounts'

import type { BoxMode } from '../../api/box-types'
import type { BoxUsage, InstaboxAccount } from '../../api/device-types'
import type { BoxRental } from '../../mexerica/box-rental'

/**
 * True while the plans are open or just closed. They open over the dialog making the Box,
 * and Escape there must not close that dialog too.
 */
function useBoxPlansOpen() {
  const plansClosedAt = useRef(0)

  useEffect(
    () =>
      boxPaywall.subscribe(() => {
        if (!boxPaywall.current()) plansClosedAt.current = Date.now()
      }),
    [],
  )

  return () => Boolean(boxPaywall.current()) || Date.now() - plansClosedAt.current < 300
}

/** The New Box form's state: its name, size and access, and making the Box with them. */
export function useNewBox({
  teamId,
  usage,
  labels,
  onCreated,
  accounts = [],
  deployment = true,
  creationMode,
  rental,
  rentalPhase,
}: {
  teamId: string
  usage: BoxUsage | null
  /** The team's own instabox accounts, which a Box may go on instead of Nuphos's. */
  accounts?: InstaboxAccount[]
  /** Whether Nuphos's own account can make Boxes here. */
  deployment?: boolean
  creationMode?: BoxMode
  /** The names already taken, to suggest the next "Box N". */
  labels: string[]
  /** Also after the paywall, when the plan bought there lets the Box be made. */
  onCreated: (deviceId: string) => void
  rental: BoxRental
  rentalPhase: ReturnType<BoxRental['phase']>
}) {
  const account = useBoxAccount(teamId, accounts, deployment)
  // A team's own account is billed by instabox: its own sizes, and no Nuphos plan or limit.
  const choices = boxSizeChoices((account.accountId ? account.sizes : usage?.sizes) ?? [])
  const quota = usage && !account.accountId ? boxQuota(usage) : null
  const [name, setName] = useState('')
  const [picked, setPicked] = useState<number>()
  const vcpus = boxCreateSize(choices, picked, quota?.left ?? null)
  const access = useBoxAccessChoice()
  const creating = rentalPhase === 'creating'
  const placeholder = nextBoxName(labels)
  const plansOpen = useBoxPlansOpen()
  const boxAvailable = useBoxAvailable()

  const create = () => {
    // The name shown as the default is the one sent, so the hint is what the Box is called.
    const request = [
      name.trim() || placeholder,
      teamId,
      vcpus,
      access.payload(),
      account.accountId,
      creationMode,
    ] as const

    return rental.submit(
      () => api.boxCreate(...request),
      onCreated,
      (error) => toast.apiError(t('Could not create computer'), error),
      !account.accountId,
    )
  }

  return {
    teamId,
    usage,
    choices,
    quota,
    name,
    setName,
    placeholder,
    vcpus,
    setPicked,
    access,
    account,
    creating,
    create,
    /** Whether a close now would be the user's: not while creating, nor an Escape meant for the plans. */
    canClose: () => !creating && (!boxAvailable || !plansOpen()),
  }
}

export type NewBoxState = ReturnType<typeof useNewBox>
