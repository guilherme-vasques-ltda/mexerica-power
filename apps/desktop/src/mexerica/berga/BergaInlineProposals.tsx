import { useInfiniteQuery } from '@tanstack/react-query'
import { Shield } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { MexeriquinhaImage } from '../MexeriquinhaImage'
import { mexeriquinhaArt } from '../mexeriquinhas'

import { answerProposal } from './client'
import { BergaInlineLoopProposals } from './LoopProposal'
import { bergaKeys, towerQuery } from './queries'

import type { BergaProposal } from './contract'

function botSummary(proposal: BergaProposal): string {
  const raw = (proposal.summary ?? proposal.role).trim()
  const firstLine = raw.split(/\r?\n/u)[0] ?? raw

  return firstLine.length > 140 ? `${firstLine.slice(0, 137)}…` : firstLine
}

async function applyDecisions(
  teamId: string,
  targets: readonly BergaProposal[],
  accept: boolean,
): Promise<{ createdCount: number; lastSessionId?: string; firstError?: unknown }> {
  let createdCount = 0
  let lastSessionId: string | undefined
  let firstError: unknown

  for (const item of targets) {
    try {
      const result = await answerProposal(teamId, item.id, accept)

      if (accept) {
        createdCount += 1
        if (result.sessionId) lastSessionId = result.sessionId
      }
    } catch (error) {
      firstError ??= error
    }
  }

  return { createdCount, lastSessionId, firstError }
}

function ProposalRow({
  proposal,
  single,
  busy,
  onDecide,
}: {
  proposal: BergaProposal
  single: boolean
  busy: boolean
  onDecide: (accept: boolean) => void
}) {
  const art = mexeriquinhaArt(proposal.id, proposal.avatar)

  return (
    <li className="flex flex-col gap-1.5 py-2.5 first:pt-1 last:pb-1">
      <div className="flex items-center gap-3">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface-muted">
          <MexeriquinhaImage
            art={art}
            state="livre"
            size={30}
            className="size-[30px] object-contain"
          />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-semibold text-primary">{proposal.name}</p>
          <p className="truncate text-[12px] text-secondary">{botSummary(proposal)}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            size="xs"
            variant={single ? 'primary' : 'secondary'}
            aria-label={`${t('Create')}: ${proposal.name}`}
            disabled={busy}
            onClick={() => onDecide(true)}
          >
            {t('Create')}
          </Button>
          <Button
            size="xs"
            variant="ghost"
            aria-label={`${t('Not now')}: ${proposal.name}`}
            disabled={busy}
            onClick={() => onDecide(false)}
          >
            {t('Not now')}
          </Button>
        </div>
      </div>
      <details className="pl-12 text-[12px] text-secondary">
        <summary className="cursor-pointer select-none font-medium text-tertiary hover:text-secondary">
          {t('Instructions')}
        </summary>
        <p className="mt-1 whitespace-pre-wrap rounded-lg border border-line-control bg-surface-muted px-3 py-2 text-[12px] leading-relaxed text-secondary">
          {proposal.role}
        </p>
      </details>
    </li>
  )
}

/**
 * Pending specialist and loop-control proposals made by Berga in this chat, rendered inline below
 * the messages so the person can review and confirm each kind separately without hunting for the
 * Control tower. Every approved Bot is created with no external connections.
 */
export function BergaInlineProposals({
  teamId,
  userId,
  sessionId,
  visible,
  responseRevision,
  onOpenSession,
}: {
  teamId: string
  userId: string
  sessionId: string
  visible: boolean
  responseRevision: string
  onOpenSession?: (sessionId: string) => void
}) {
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(() => new Set())
  const tower = useInfiniteQuery(
    {
      ...towerQuery(teamId, userId),
      enabled: visible && Boolean(teamId && userId),
      retry: false,
    },
    queryClient,
  )
  const lastRevision = useRef(responseRevision)

  useEffect(() => {
    if (!visible || lastRevision.current === responseRevision) return
    lastRevision.current = responseRevision
    void queryClient.invalidateQueries({ queryKey: bergaKeys.tower(teamId, userId) })
  }, [responseRevision, teamId, userId, visible])

  const allProposals = tower.data?.pages[0]?.proposals ?? []
  const scoped = allProposals.filter(
    (proposal) => !proposal.originSessionId || proposal.originSessionId === sessionId,
  )
  const pending = scoped.filter(
    (proposal) => proposal.kind !== 'handoff' && proposal.kind !== 'loop_control',
  )
  const loopPending = scoped.filter((proposal) => proposal.kind === 'loop_control')

  if (!pending.length && !loopPending.length) return null

  async function decideLoop(proposal: BergaProposal, accept: boolean) {
    setBusyIds((prev) => new Set([...prev, proposal.id]))
    try {
      await answerProposal(teamId, proposal.id, accept)
      await queryClient.invalidateQueries({ queryKey: bergaKeys.tower(teamId, userId) })
      if (accept) toast.success(t('Loop updated'))
    } catch (error) {
      await queryClient.invalidateQueries({ queryKey: bergaKeys.tower(teamId, userId) })
      toast.apiError(t('Could not answer the proposal'), error)
    } finally {
      setBusyIds((prev) => {
        const next = new Set(prev)

        next.delete(proposal.id)

        return next
      })
    }
  }

  async function decide(targets: readonly BergaProposal[], accept: boolean) {
    if (!targets.length) return
    const ids = targets.map((item) => item.id)

    setBusyIds((prev) => new Set([...prev, ...ids]))
    try {
      const { createdCount, lastSessionId, firstError } = await applyDecisions(
        teamId,
        targets,
        accept,
      )

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: bergaKeys.tower(teamId, userId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.agentSessions(teamId) }),
      ])
      if (accept && createdCount > 0) {
        const title =
          createdCount === 1 ? t('Bot created') : t('{count} Bots created', { count: createdCount })

        if (createdCount === 1 && lastSessionId && onOpenSession) {
          toast.success(title, undefined, {
            action: { label: t('Open'), onClick: () => onOpenSession(lastSessionId) },
          })
        } else toast.success(title)
      }
      if (firstError) toast.apiError(t('Could not answer the proposal'), firstError)
    } finally {
      setBusyIds((prev) => {
        const next = new Set(prev)

        for (const id of ids) next.delete(id)

        return next
      })
    }
  }

  const anyBusy = pending.some((item) => busyIds.has(item.id))

  return (
    <>
      {pending.length > 0 && (
        <section
          aria-label={t('Berga proposal')}
          data-berga-inline-proposals=""
          className="my-3 rounded-xl border border-line-control bg-surface-raised px-4 py-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p aria-live="polite" className="text-[13px] font-semibold text-primary">
              {pending.length === 1
                ? t('Berga suggests creating a new Bot')
                : t('Berga suggests creating {count} Bots', { count: pending.length })}
            </p>
            <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-status-success">
              <Shield className="size-3.5 shrink-0" strokeWidth={2} aria-hidden />
              {t('No external access until you allow it')}
            </span>
          </div>

          <ul className="mt-2.5 divide-y divide-line-control">
            {pending.map((proposal) => (
              <ProposalRow
                key={proposal.id}
                proposal={proposal}
                single={pending.length === 1}
                busy={busyIds.has(proposal.id)}
                onDecide={(accept) => void decide([proposal], accept)}
              />
            ))}
          </ul>

          {pending.length > 1 && (
            <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-line-control pt-2.5">
              <Button size="xs" disabled={anyBusy} onClick={() => void decide(pending, true)}>
                {t('Create all {count} Bots', { count: pending.length })}
              </Button>
              <Button
                size="xs"
                variant="ghost"
                disabled={anyBusy}
                onClick={() => void decide(pending, false)}
              >
                {t('Dismiss all')}
              </Button>
            </div>
          )}
        </section>
      )}
      <BergaInlineLoopProposals
        proposals={loopPending}
        busyIds={busyIds}
        onDecide={(proposal, accept) => void decideLoop(proposal, accept)}
      />
    </>
  )
}
