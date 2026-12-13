// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMutation, useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { StatusDot } from '../../components/ui/status-dot'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { BergaError, dismissAutopilotProposal, runAutopilotDiagnose } from './client'
import { autopilotReasonLabel, autopilotVerdictLabel, shortTime } from './labels'
import { autopilotProposalsQuery, bergaKeys, useBergaAutopilotEnabled } from './queries'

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
          <StatusDot tone={proposal.verdict === 'nudge' ? 'unread' : 'warning'} label={verdict} />
          {verdict}
        </span>
        {proposal.analyzedAt && (
          <span className="shrink-0 tabular-nums text-tertiary">
            {shortTime(proposal.analyzedAt)}
          </span>
        )}
      </div>
      <div className="[overflow-wrap:anywhere]">
        <p className="font-semibold text-primary">{proposal.taskTitle || t('Untitled')}</p>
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
        <Button size="xs" onClick={() => onOpenSession(proposal.sessionId)}>
          {t('Open task')}
        </Button>
        <Button
          size="xs"
          variant="secondary"
          disabled={dismiss.isPending}
          onClick={() => dismiss.mutate()}
        >
          {t('Dismiss')}
        </Button>
      </div>
    </li>
  )
}

/** Manual diagnostic check for private stalled tasks: read-only proposals, zero automatic sends. */
export function AutopilotPanel({ teamId, userId, onOpenSession }: Props) {
  const enabled = useBergaAutopilotEnabled(teamId)
  const list = useQuery({ ...autopilotProposalsQuery(teamId, userId), enabled }, queryClient)
  const diagnose = useMutation(
    {
      mutationFn: () => runAutopilotDiagnose(teamId, locale),
      networkMode: 'always',
      onSuccess: (result) => {
        queryClient.setQueryData(bergaKeys.autopilot(teamId, userId), result.proposals)
        if (result.checked === 0) {
          toast.info(t('No stalled private tasks found.'))
        } else if (result.created > 0) {
          toast.success(
            t('Checked {checked} tasks · {created} to review', {
              checked: result.checked,
              created: result.created,
            }),
          )
        } else {
          toast.info(
            t('Checked {checked} tasks · nothing needs attention', { checked: result.checked }),
          )
        }
      },
      onError: (error) => {
        if (error instanceof BergaError && error.status === 409)
          toast.info(t('Connect a computer with an AI account to check stalled tasks.'))
        else toast.error(t('Could not check stalled tasks.'))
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
    </section>
  )
}
