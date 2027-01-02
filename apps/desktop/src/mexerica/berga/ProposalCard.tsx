import { useMutation } from '@tanstack/react-query'
import { UserPlus } from 'lucide-react'
import { useState } from 'react'

import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { botInterviewOffered } from '../bot-interview/offer'
import { openBotInterview } from '../bot-interview/open'

import { answerProposal } from './client'
import { shortTime } from './labels'
import { LoopProposalCard } from './LoopProposal'
import { proposalFailed } from './proposal-failed'

import type { BergaProposal } from './contract'

export function ProposalCard({
  proposal,
  teamId,
  refresh,
  onOpenSession,
}: {
  proposal: BergaProposal
  teamId: string
  refresh: () => Promise<unknown>
  onOpenSession: (sessionId: string) => void
}) {
  const [confirm, setConfirm] = useState(false)
  const handoff = proposal.kind === 'handoff'
  const loopControl = proposal.kind === 'loop_control'
  const origin = proposal.originSessionId
  const successTitle = loopControl
    ? t('Loop updated')
    : handoff
      ? t('Handoff approved')
      : t('Bot created')
  const answer = useMutation(
    {
      mutationFn: (accept: boolean) => answerProposal(teamId, proposal.id, accept),
      onSuccess: async (result, accept) => {
        await refresh()
        if (!accept) return
        const sessionId = result.sessionId

        if (sessionId && !handoff && !loopControl && (await botInterviewOffered(teamId))) {
          toast.success(successTitle, t('See how it answers before it starts working.'), {
            action: {
              label: t('Interview'),
              onClick: () => openBotInterview({ teamId, sessionId, name: proposal.name }),
            },
          })
        } else if (sessionId) {
          toast.success(successTitle, undefined, {
            action: { label: t('Open'), onClick: () => onOpenSession(sessionId) },
          })
        } else toast.success(successTitle)
      },
    },
    queryClient,
  )

  async function send(accept: boolean) {
    try {
      await answer.mutateAsync(accept)
    } catch (error) {
      await refresh()
      proposalFailed(error)
    }
  }

  if (loopControl) {
    return (
      <LoopProposalCard
        proposal={proposal}
        pending={answer.isPending}
        onSend={(accept) => void send(accept)}
        onOpenSession={onOpenSession}
      />
    )
  }

  return (
    <li className="rounded-lg border border-line-control/70 bg-surface-raised p-3 text-[12.5px]">
      <p className="text-[11px] font-medium uppercase tracking-wide text-tertiary">
        {handoff ? t('Handoff between Bots') : t('New specialist')}
      </p>
      <p className="mt-0.5 font-semibold text-primary">
        {handoff ? t('Pass to {name}', { name: proposal.name }) : proposal.name}
      </p>
      {handoff && proposal.role ? (
        <div className="mt-2">
          <p className="text-tertiary">{t('Instructions')}</p>
          <p className="whitespace-pre-wrap break-words text-secondary">{proposal.role}</p>
        </div>
      ) : (
        proposal.role && <p className="mt-0.5 text-secondary">{proposal.role}</p>
      )}
      <p className="mt-0.5 text-tertiary">{shortTime(proposal.createdAt)}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button
          size="xs"
          disabled={answer.isPending || (handoff && !proposal.role)}
          onClick={() => (handoff ? void send(true) : setConfirm(true))}
        >
          {handoff ? t('Approve handoff') : t('Create without connections')}
        </Button>
        <Button
          size="xs"
          variant="secondary"
          disabled={answer.isPending}
          onClick={() => void send(false)}
        >
          {t('Not now')}
        </Button>
        {origin && (
          <Button size="xs" variant="ghost" onClick={() => onOpenSession(origin)}>
            {t('Open origin conversation')}
          </Button>
        )}
      </div>
      {!handoff && (
        <AppAlertDialog
          open={confirm}
          title={t('Create {name}?', { name: proposal.name })}
          description={t(
            'The Bot is created with no connections. You choose what it may reach later, in its settings.',
          )}
          confirmLabel={t('Create Bot')}
          icon={<UserPlus className="h-4 w-4" strokeWidth={2} aria-hidden />}
          onConfirm={() => send(true)}
          onClose={() => setConfirm(false)}
        />
      )}
    </li>
  )
}
