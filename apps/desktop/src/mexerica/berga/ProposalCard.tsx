import { useMutation } from '@tanstack/react-query'
import { Sparkles } from 'lucide-react'
import { useState } from 'react'

import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { answerProposal } from './client'
import { shortTime } from './labels'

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
  const origin = proposal.originSessionId
  const answer = useMutation(
    {
      mutationFn: (accept: boolean) => answerProposal(teamId, proposal.id, accept),
      onSuccess: async (result, accept) => {
        await refresh()
        if (!accept) return
        const sessionId = result.sessionId

        if (sessionId) {
          toast.success(handoff ? t('Handoff approved') : t('Bot created'), undefined, {
            action: { label: t('Open'), onClick: () => onOpenSession(sessionId) },
          })
        } else toast.success(handoff ? t('Handoff approved') : t('Bot created'))
      },
    },
    queryClient,
  )

  async function send(accept: boolean) {
    try {
      await answer.mutateAsync(accept)
    } catch (error) {
      toast.apiError(t('Could not answer the proposal'), error)
    }
  }

  return (
    <li className="rounded-xl border border-line-control/70 bg-surface-raised p-3.5 text-[12.5px]">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-tertiary">
            {handoff ? t('Handoff between Bots') : t('New specialist')}
          </p>
          <p className="mt-0.5 text-[14px] font-semibold text-primary">
            {handoff ? t('Pass to {name}', { name: proposal.name }) : proposal.name}
          </p>
          {proposal.role && <p className="mt-0.5 text-secondary">{proposal.role}</p>}
        </div>
        <span className="shrink-0 text-[12px] tabular-nums text-tertiary">
          {shortTime(proposal.createdAt)}
        </span>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          size="xs"
          disabled={answer.isPending}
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
          icon={<Sparkles className="h-4 w-4" strokeWidth={2} />}
          onConfirm={() => send(true)}
          onClose={() => setConfirm(false)}
        />
      )}
    </li>
  )
}
