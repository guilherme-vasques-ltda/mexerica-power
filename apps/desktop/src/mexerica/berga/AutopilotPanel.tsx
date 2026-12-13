// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMutation, useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { Search } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { diagnoseErrorNotice, diagnoseSuccessNotice } from './autopilot-notices'
import { BergaError, dismissAutopilotProposal, runAutopilotDiagnose } from './client'
import { autopilotReasonLabel, autopilotVerdictLabel, shortTime } from './labels'
import { autopilotProposalsQuery, bergaKeys, useBergaAutopilotEnabled } from './queries'

import type { AutopilotNotice } from './autopilot-notices'
import type { AutopilotProposal } from './contract'

type Props = {
  teamId: string
  userId: string
  onOpenSession: (sessionId: string) => void
}

function ProposalItem({
  proposal,
  teamId,
  userId,
  onOpenSession,
}: Props & { proposal: AutopilotProposal }) {
  const verdict = autopilotVerdictLabel(proposal.verdict)
  const title = proposal.taskTitle || t('Untitled')
  const dismiss = useMutation(
    {
      mutationFn: () => dismissAutopilotProposal(teamId, proposal.id),
      networkMode: 'always',
      onError: (error) => {
        if (error instanceof BergaError && error.status === 409)
          toast.info(t('This proposal is already closed.'))
        else toast.error(t('Could not dismiss this proposal.'))
      },
      onSettled: async () => {
        await queryClient.invalidateQueries({ queryKey: bergaKeys.autopilot(teamId, userId) })
      },
    },
    queryClient,
  )

  return (
    <li className="space-y-2 rounded-lg border border-line-control/70 bg-surface-raised p-3 text-[12.5px]">
      <div className="flex items-center justify-between gap-2 text-xs text-secondary">
        <span className="flex items-center gap-1.5 font-medium">
          <span
            aria-hidden
            className={clsx(
              'inline-block size-1.5 shrink-0 rounded-full',
              proposal.verdict === 'nudge' ? 'bg-action-primary' : 'bg-status-warning',
            )}
          />
          {verdict}
        </span>
        {proposal.analyzedAt && (
          <span className="shrink-0 tabular-nums text-tertiary">
            {shortTime(proposal.analyzedAt)}
          </span>
        )}
      </div>
      <div className="[overflow-wrap:anywhere]">
        <p className="font-semibold text-primary">{title}</p>
        <p className="mt-0.5 text-xs text-tertiary">{autopilotReasonLabel(proposal.reasonCode)}</p>
        <p className="mt-1 leading-snug text-secondary">{proposal.summary}</p>
      </div>
      {proposal.verdict === 'nudge' && proposal.suggestedReply && (
        <div className="space-y-1 rounded-lg bg-surface-sunken p-2 text-primary [overflow-wrap:anywhere]">
          <p className="text-xs text-secondary">{t('Suggested reply')}</p>
          <p dir="auto" className="select-text whitespace-pre-wrap">
            {proposal.suggestedReply}
          </p>
          <p className="text-[11px] text-tertiary">
            {t('Diagnostic only — open the task to reply.')}
          </p>
        </div>
      )}
      <div className="flex flex-wrap gap-1.5">
        <Button
          size="xs"
          aria-label={t('Open task: {title}', { title })}
          onClick={() => onOpenSession(proposal.sessionId)}
        >
          {t('Open task')}
        </Button>
        <Button
          size="xs"
          variant="secondary"
          aria-label={t('Dismiss proposal: {title}', { title })}
          disabled={dismiss.isPending}
          onClick={() => dismiss.mutate()}
        >
          {t('Dismiss')}
        </Button>
      </div>
    </li>
  )
}

function AutopilotBody({
  isPending,
  isError,
  hasData,
  proposals,
  teamId,
  userId,
  onRetry,
  onOpenSession,
}: {
  isPending: boolean
  isError: boolean
  hasData: boolean
  proposals: AutopilotProposal[]
  teamId: string
  userId: string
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
            <ProposalItem
              key={proposal.id}
              proposal={proposal}
              teamId={teamId}
              userId={userId}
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

/** Manual diagnostic check for private stalled tasks: read-only proposals, zero automatic sends. */
export function AutopilotPanel({ teamId, userId, onOpenSession }: Props) {
  const enabled = useBergaAutopilotEnabled(teamId)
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
        onRetry={() => void list.refetch()}
        onOpenSession={onOpenSession}
      />
    </section>
  )
}
