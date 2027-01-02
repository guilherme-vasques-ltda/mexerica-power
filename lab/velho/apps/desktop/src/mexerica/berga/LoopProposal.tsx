import { Shield } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { shortTime } from './labels'

import type { BergaProposal } from './contract'

function loopActionLabels(operation: BergaProposal['operation']) {
  if (operation === 'resume') return { title: t('Resume this loop'), button: t('Resume') }
  if (operation === 'cancel') return { title: t('Cancel this loop'), button: t('Cancel loop') }

  return { title: t('Pause this loop'), button: t('Pause') }
}

function LoopProposalRow({
  proposal,
  busy,
  onDecide,
}: {
  proposal: BergaProposal
  busy: boolean
  onDecide: (accept: boolean) => void
}) {
  const labels = loopActionLabels(proposal.operation)
  const summary = proposal.loopSummary
  const reason = summary?.reason || proposal.name

  return (
    <li className="flex flex-col gap-1.5 py-2.5 first:pt-1 last:pb-1">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-semibold text-primary">
            {labels.title}: {reason}
          </p>
          {summary && (
            <p className="truncate text-[12px] text-secondary">
              {t('Loop check {count} of {max}', { count: summary.checks, max: summary.maxChecks })}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            size="xs"
            variant="primary"
            aria-label={`${labels.button}: ${reason}`}
            disabled={busy}
            onClick={() => onDecide(true)}
          >
            {labels.button}
          </Button>
          <Button
            size="xs"
            variant="ghost"
            aria-label={`${t('Not now')}: ${reason}`}
            disabled={busy}
            onClick={() => onDecide(false)}
          >
            {t('Not now')}
          </Button>
        </div>
      </div>
    </li>
  )
}

/** Inline card for pending Loop pause/resume/cancel proposals, kept separate from Bot creation. */
export function BergaInlineLoopProposals({
  proposals,
  busyIds,
  onDecide,
}: {
  proposals: readonly BergaProposal[]
  busyIds: ReadonlySet<string>
  onDecide: (proposal: BergaProposal, accept: boolean) => void
}) {
  if (!proposals.length) return null

  return (
    <section
      aria-label={t('Loop action')}
      data-berga-inline-loop-proposals=""
      className="my-3 rounded-xl border border-line-control bg-surface-raised px-4 py-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p aria-live="polite" className="text-[13px] font-semibold text-primary">
          {t('Berga suggests changing a loop')}
        </p>
        <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-secondary">
          <Shield className="size-3.5 shrink-0" strokeWidth={2} aria-hidden />
          {t('Refused if the loop changed after this proposal.')}
        </span>
      </div>

      <ul className="mt-2.5 divide-y divide-line-control">
        {proposals.map((proposal) => (
          <LoopProposalRow
            key={proposal.id}
            proposal={proposal}
            busy={busyIds.has(proposal.id)}
            onDecide={(accept) => onDecide(proposal, accept)}
          />
        ))}
      </ul>
    </section>
  )
}

/** Tower card for a Loop pause/resume/cancel proposal. */
export function LoopProposalCard({
  proposal,
  pending,
  onSend,
  onOpenSession,
}: {
  proposal: BergaProposal
  pending: boolean
  onSend: (accept: boolean) => void
  onOpenSession: (sessionId: string) => void
}) {
  const labels = loopActionLabels(proposal.operation)
  const summary = proposal.loopSummary
  const origin = proposal.originSessionId

  return (
    <li className="rounded-lg border border-line-control/70 bg-surface-raised p-3 text-[12.5px]">
      <p className="text-[11px] font-medium uppercase tracking-wide text-tertiary">
        {t('Loop action')}
      </p>
      <p className="mt-0.5 font-semibold text-primary">
        {labels.title}: {summary?.reason || proposal.name}
      </p>
      {summary && (
        <p className="mt-0.5 text-secondary">
          {t('Loop check {count} of {max}', { count: summary.checks, max: summary.maxChecks })}
        </p>
      )}
      <p className="mt-0.5 text-tertiary">
        {t('Refused if the loop changed after this proposal.')}
      </p>
      <p className="mt-0.5 text-tertiary">{shortTime(proposal.createdAt)}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button size="xs" disabled={pending} onClick={() => onSend(true)}>
          {labels.button}
        </Button>
        <Button size="xs" variant="secondary" disabled={pending} onClick={() => onSend(false)}>
          {t('Not now')}
        </Button>
        {origin && (
          <Button size="xs" variant="ghost" onClick={() => onOpenSession(origin)}>
            {t('Open origin conversation')}
          </Button>
        )}
      </div>
    </li>
  )
}
