// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMutation, useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { diagnoseErrorNotice, diagnoseSuccessNotice } from './autopilot-notices'
import { AutopilotProposalCard } from './AutopilotProposalCard'
import { runAutopilotDiagnose } from './client'
import {
  autopilotProposalsQuery,
  bergaKeys,
  useBergaAutopilotAssistedEnabled,
  useBergaAutopilotEnabled,
} from './queries'

import type { AutopilotNotice } from './autopilot-notices'
import type { AutopilotProposal } from './contract'

type Props = {
  teamId: string
  userId: string
  onOpenSession: (sessionId: string) => void
}

function AutopilotBody({
  isPending,
  isError,
  hasData,
  proposals,
  teamId,
  userId,
  assistedEnabled,
  onStatus,
  onRetry,
  onOpenSession,
}: {
  isPending: boolean
  isError: boolean
  hasData: boolean
  proposals: AutopilotProposal[]
  teamId: string
  userId: string
  assistedEnabled: boolean
  onStatus: (message: string) => void
  onRetry: () => void
  onOpenSession: (sessionId: string) => void
}) {
  if (isPending && !hasData) {
    return (
      <p role="status" className="text-[12.5px] text-secondary">
        {t('Loading…')}
      </p>
    )
  }
  if (isError && !hasData) {
    return (
      <div className="flex items-center gap-2 text-[12.5px] text-secondary">
        <span>{t('Could not load stalled tasks.')}</span>
        <Button size="xs" variant="secondary" onClick={onRetry}>
          {t('Retry')}
        </Button>
      </div>
    )
  }

  return (
    <>
      {isError && (
        <div className="flex items-center gap-2 text-xs text-secondary">
          <span>{t('Showing previous results · could not refresh.')}</span>
          <Button size="xs" variant="secondary" onClick={onRetry}>
            {t('Retry')}
          </Button>
        </div>
      )}
      {proposals.length === 0 ? (
        <p className="text-[12.5px] text-secondary">
          {t(
            'Run a manual check to spot private tasks that stopped waiting on you. Nothing is sent automatically.',
          )}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {proposals.map((proposal) => (
            <AutopilotProposalCard
              key={proposal.id}
              proposal={proposal}
              teamId={teamId}
              userId={userId}
              assistedEnabled={assistedEnabled}
              onStatus={onStatus}
              onOpenSession={onOpenSession}
            />
          ))}
        </ul>
      )}
    </>
  )
}

function showDiagnoseNotice(notice: AutopilotNotice) {
  if (notice.kind === 'error') toast.error(notice.text)
  else if (notice.kind === 'success') toast.success(notice.text)
  else toast.info(notice.text)
}

/** Stalled private task diagnostics with explicit human-confirmed reply sending (zero auto-send). */
export function AutopilotPanel({ teamId, userId, onOpenSession }: Props) {
  const enabled = useBergaAutopilotEnabled(teamId)
  const assistedEnabled = useBergaAutopilotAssistedEnabled(teamId)
  const list = useQuery({ ...autopilotProposalsQuery(teamId, userId), enabled }, queryClient)
  const [statusMessage, setStatusMessage] = useState('')
  const diagnose = useMutation(
    {
      mutationFn: () => runAutopilotDiagnose(teamId, locale),
      networkMode: 'always',
      onSuccess: (result) => {
        queryClient.setQueryData(bergaKeys.autopilot(teamId, userId), result.proposals)
        const notice = diagnoseSuccessNotice(result)

        setStatusMessage(notice.text)
        showDiagnoseNotice(notice)
      },
      onError: (error) => {
        const notice = diagnoseErrorNotice(error)

        setStatusMessage(notice.text)
        showDiagnoseNotice(notice)
      },
    },
    queryClient,
  )

  if (!enabled) return null
  const proposals = list.data ?? []

  return (
    <section aria-label={t('Stalled tasks')} className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="min-w-0 flex-1 truncate text-[13px] font-semibold text-primary">
          {t('Stalled tasks')}
          {proposals.length > 0 && (
            <span className="ml-1.5 font-medium tabular-nums text-secondary">
              {proposals.length}
            </span>
          )}
        </h2>
        <Button
          size="xs"
          variant="secondary"
          disabled={diagnose.isPending}
          onClick={() => diagnose.mutate()}
        >
          <Search aria-hidden className="size-3.5" />
          {diagnose.isPending ? t('Checking…') : t('Check now')}
        </Button>
      </div>
      {statusMessage && (
        <p role="status" aria-live="polite" className="sr-only">
          {statusMessage}
        </p>
      )}
      <AutopilotBody
        isPending={list.isPending}
        isError={list.isError}
        hasData={list.data !== undefined}
        proposals={proposals}
        teamId={teamId}
        userId={userId}
        assistedEnabled={assistedEnabled}
        onStatus={setStatusMessage}
        onRetry={() => void list.refetch()}
        onOpenSession={onOpenSession}
      />
    </section>
  )
}
