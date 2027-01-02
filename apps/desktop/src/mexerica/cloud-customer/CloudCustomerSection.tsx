import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { t } from '../../i18n'
import { parseAtlasError } from '../../api/errors'
import { useTeamMemberList } from '../../hooks/useTeamMemberList'
import { LoadFailed } from '../../views/settings/shared'
import {
  cloudCustomerOfferQueryOptions,
  cloudCustomerQueryOptions,
  purchaseIsInProgress,
} from './cloud-customer'
import { CloudCustomerContent } from './CloudCustomerContent'
import { useCloudCustomerActions } from './useCloudCustomerActions'

import type {
  CloudCustomerAnswer,
  CloudCustomerSelection,
} from '../../../shared/mexerica/cloud-customer.ts'
import type { CloudCustomerTransport } from './cloud-customer'
import type { ReadyActions } from './CloudCustomerStatus'

function answerWithOffer(
  answer: CloudCustomerAnswer | undefined,
): answer is Extract<CloudCustomerAnswer, { kind: 'offer' }> {
  return answer?.kind === 'offer' && !purchaseIsInProgress(answer.purchase)
}

function asksForSelection(answer: CloudCustomerAnswer | undefined): boolean {
  if (!answer || answer.kind === 'hidden') return false

  return (
    (answer.kind === 'offer' || (answer.kind === 'unavailable' && answer.reason === 'stock')) &&
    !answer.purchase
  )
}

/** A team with more people starts on the only audience that can cover them. */
function firstSelection(
  answer: CloudCustomerAnswer | undefined,
  memberCount: number,
): CloudCustomerSelection {
  const { audience, people } = answer?.kind === 'offer' ? answer.offer : {}

  if (audience && people) return { audience, people, interval: 'month' }

  return memberCount > 1
    ? { audience: 'business', people: memberCount, interval: 'month' }
    : { audience: 'personal', people: 1, interval: 'month' }
}

export function CloudCustomerSection({
  teamId,
  isAdmin,
  transport,
  openExternal,
  onOpenComputer,
  onOpenSupport,
  readyActions,
}: {
  teamId: string
  isAdmin: boolean
  transport: CloudCustomerTransport
  openExternal: (url: string) => Promise<void>
  onOpenComputer?: (deviceId: string) => void
  onOpenSupport?: () => void
  readyActions?: ReadyActions
}) {
  const members = useTeamMemberList(teamId, isAdmin)
  const memberCount = Math.max(1, members?.length ?? 1)
  const readQuery = useQuery(cloudCustomerQueryOptions(transport, teamId))
  const baseAnswer = readQuery.data
  const [selectionState, setSelection] = useState<CloudCustomerSelection>({
    audience: 'personal',
    people: 1,
    interval: 'month',
  })
  const [selectionTouched, setSelectionTouched] = useState(false)
  const selection = selectionTouched ? selectionState : firstSelection(baseAnswer, memberCount)
  const asksForOffer = isAdmin && asksForSelection(baseAnswer)
  const offerQuery = useQuery({
    ...cloudCustomerOfferQueryOptions(transport, teamId, selection),
    enabled: asksForOffer,
  })
  const answer = asksForOffer
    ? offerQuery.data?.kind === 'hidden'
      ? baseAnswer
      : (offerQuery.data ?? baseAnswer)
    : baseAnswer
  const visibleAnswer = answer && answer.kind !== 'hidden' ? answer : undefined
  const offer = answerWithOffer(answer) ? answer.offer : undefined
  const selectionMatches =
    offer?.audience === selection.audience &&
    offer.people === selection.people &&
    (offer.interval ?? 'month') === selection.interval
  const selectedOffer = selectionMatches ? offer : undefined
  const maxPeople = selectedOffer?.maxPeople
  const minimumPeople = selection.audience === 'business' ? memberCount : 1
  const tooFewSeats =
    offerQuery.isError && parseAtlasError(offerQuery.error).code === 'seats_below_members'
  const canConfirm = Boolean(
    selectedOffer &&
    (selection.audience !== 'business' || maxPeople === undefined || memberCount <= maxPeople),
  )
  const actions = useCloudCustomerActions({
    teamId,
    transport,
    selection,
    offer: selectedOffer,
    canConfirm,
    serverNotify: visibleAnswer?.notifyMe === true,
    resumeOffer: visibleAnswer?.resumeOffer,
    openExternal,
  })

  if (readQuery.isError && !baseAnswer)
    return (
      <LoadFailed
        message={t('Couldn’t load your plan.')}
        onRetry={() => void readQuery.refetch()}
      />
    )
  if (!baseAnswer || baseAnswer.kind === 'hidden') return null

  return (
    <CloudCustomerContent
      answer={answer ?? baseAnswer}
      offer={selectedOffer}
      selection={selection}
      isAdmin={isAdmin}
      busy={actions.busy}
      hasPurchase={Boolean(baseAnswer.purchase || visibleAnswer?.purchase)}
      notificationActive={actions.notificationActive}
      supportNeeded={actions.supportNeeded}
      notice={tooFewSeats ? 'seats_below_members' : actions.notice}
      choosing={asksForOffer && (baseAnswer.kind === 'offer' || answer?.kind === 'offer')}
      memberCount={members?.length}
      minimumPeople={minimumPeople}
      maxPeople={maxPeople}
      canConfirm={canConfirm}
      readFailed={readQuery.isError}
      offerFailed={offerQuery.isError && asksForOffer && !tooFewSeats}
      onRetryRead={() => void readQuery.refetch()}
      onRetryOffer={() => void offerQuery.refetch()}
      onOpenPayment={actions.openPayment}
      onOpenComputer={onOpenComputer}
      onOpenSupport={onOpenSupport}
      readyActions={readyActions}
      onBuy={() => void actions.buy()}
      onResume={() => void actions.resume()}
      onToggleNotification={() => void actions.toggleNotification()}
      onAudienceChange={(audience) => {
        setSelectionTouched(true)
        setSelection({
          ...selection,
          audience,
          people: audience === 'business' ? Math.max(memberCount, selection.people) : 1,
        })
      }}
      onIntervalChange={(interval) => {
        setSelectionTouched(true)
        setSelection({ ...selection, interval })
      }}
      onPeopleChange={(people) => {
        setSelectionTouched(true)
        setSelection({ ...selection, people })
      }}
    />
  )
}
