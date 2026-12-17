import { AlertCircle, CheckCircle2, ChevronRight } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { AutonomyPanel } from './AutonomyPanel'
import { AutopilotPanel } from './AutopilotPanel'
import { BriefNotice } from './BriefNotice'
import { anyStatusLabel, shortTime, statusLabel } from './labels'
import { ProposalCard } from './ProposalCard'
import { StatusIcon } from './StatusIcon'

import type { BriefChange } from './brief-model'
import type { Autonomy, BergaProposal, BergaRequest, BriefItem } from './contract'
import type { TowerRow } from './tower-model'
import type { Selection } from './TowerList'

type BriefWriter = { pending: boolean; mutate: (change: BriefChange) => void }

type Props = {
  teamId: string
  userId: string
  autonomy?: Autonomy
  proposals: BergaProposal[]
  notices: BriefItem[]
  focus: boolean
  total: number | null
  briefWrite: BriefWriter
  needsRows: TowerRow[]
  needsRequests: BergaRequest[]
  autopilotCount: number
  settingsOpen: boolean
  botName: (botId: string) => string | undefined
  refresh: () => Promise<unknown>
  onSelect: (selection: Selection) => void
  onAnswerInInbox: (row: TowerRow) => void
  onOpenSession: (sessionId: string) => void
}

function BriefActionCard({
  item,
  focus,
  write,
  onOpenSession,
}: {
  item: BriefItem
  focus: boolean
  write: BriefWriter
  onOpenSession: (sessionId: string) => void
}) {
  const { sessionId } = item
  const onOpen = sessionId
    ? () => {
        write.mutate({ kind: 'opened', id: item.id })
        onOpenSession(sessionId)
      }
    : undefined

  return (
    <div className="rounded-xl border border-status-attention/35 bg-surface-raised p-1.5 shadow-xs">
      <ul className="flex flex-col">
        <BriefNotice
          item={item}
          focus={focus}
          pending={write.pending}
          onOpen={onOpen}
          onSeen={() => write.mutate({ kind: 'opened', id: item.id })}
          onDismiss={() => write.mutate({ kind: 'dismiss', id: item.id })}
        />
      </ul>
    </div>
  )
}

function WorkAttentionList({
  rows,
  requests,
  botName,
  onSelect,
  onAnswerInInbox,
}: {
  rows: TowerRow[]
  requests: BergaRequest[]
  botName: (botId: string) => string | undefined
  onSelect: (selection: Selection) => void
  onAnswerInInbox: (row: TowerRow) => void
}) {
  if (!rows.length && !requests.length) return null

  return (
    <ul className="flex flex-col gap-2">
      {requests.map((request) => (
        <li
          key={request.id}
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-status-attention/35 bg-surface-raised px-3.5 py-2.5"
        >
          <button
            type="button"
            onClick={() => onSelect({ kind: 'request', id: request.id })}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-line-focus"
          >
            <StatusIcon status={request.status} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13.5px] font-semibold text-primary">
                {request.title || t('Untitled')}
              </span>
              <span className="block truncate text-[12px] text-secondary">
                {anyStatusLabel(request.status)}
              </span>
            </span>
            <ChevronRight aria-hidden className="size-4 shrink-0 text-tertiary" />
          </button>
        </li>
      ))}
      {rows.map((row) => {
        const executor = row.botName ?? (row.botId ? botName(row.botId) : undefined)
        const needsInbox = row.live === 'attention' && row.inbox

        return (
          <li
            key={row.sessionId}
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-status-attention/35 bg-surface-raised px-3.5 py-2.5"
          >
            <button
              type="button"
              onClick={() => onSelect({ kind: 'item', id: row.sessionId })}
              className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-line-focus"
            >
              <StatusIcon status={row.live} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-semibold text-primary">
                  {row.title || t('Untitled')}
                </span>
                <span className="block truncate text-[12px] text-secondary">
                  {[executor, statusLabel(row.live), shortTime(row.updatedAt)]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
              {!needsInbox && (
                <ChevronRight aria-hidden className="size-4 shrink-0 text-tertiary" />
              )}
            </button>
            {needsInbox && (
              <Button size="xs" onClick={() => onAnswerInInbox(row)}>
                {t('Answer in Inbox')}
              </Button>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/** Band 1 of the Control tower: everything waiting on the user right now, in one place. */
export function TowerNeedsYou({
  teamId,
  userId,
  autonomy,
  proposals,
  notices,
  focus,
  total,
  briefWrite,
  needsRows,
  needsRequests,
  autopilotCount,
  settingsOpen,
  botName,
  refresh,
  onSelect,
  onAnswerInInbox,
  onOpenSession,
}: Props) {
  const briefItems = notices.toSorted((a, b) => Number(b.urgent) - Number(a.urgent))
  const suggestedRules = (autonomy?.rules ?? []).filter((rule) => rule.status === 'suggested')
  const showAutonomyInline = suggestedRules.length > 0 && !settingsOpen
  const showAutopilotInline = autopilotCount > 0 && !settingsOpen
  const inlineCount = proposals.length + needsRows.length + needsRequests.length
  const visibleTotal = settingsOpen ? inlineCount : total

  if (visibleTotal === null || (settingsOpen && !inlineCount)) return null

  if (total === 0) {
    return (
      <div
        role="status"
        className="flex items-center gap-2.5 rounded-xl border border-status-success/30 bg-status-success/5 px-4 py-2.5 text-[13px] text-primary"
      >
        <CheckCircle2 aria-hidden className="size-4 shrink-0 text-status-success" />
        <span>{t('All clear — nothing waiting on you.')}</span>
      </div>
    )
  }

  return (
    <section aria-label={t('Needs you now')} className="flex flex-col gap-2.5">
      <div className="flex items-center gap-2">
        <AlertCircle aria-hidden className="size-3.5 text-status-attention" />
        <h2 className="text-[12px] font-semibold uppercase tracking-wide text-status-attention">
          {t('Needs you now')}
        </h2>
        <span className="rounded-full bg-status-attention/20 px-2 py-0.5 text-[11.5px] font-semibold leading-none tabular-nums text-status-attention">
          {visibleTotal}
        </span>
      </div>
      <div className="flex flex-col gap-2.5 rounded-2xl border border-status-attention/35 bg-status-attention/10 p-3.5 @[40rem]:p-4">
        {!settingsOpen &&
          briefItems.map((item) => (
            <BriefActionCard
              key={item.id}
              item={item}
              focus={focus}
              write={briefWrite}
              onOpenSession={onOpenSession}
            />
          ))}
        <WorkAttentionList
          rows={needsRows}
          requests={needsRequests}
          botName={botName}
          onSelect={onSelect}
          onAnswerInInbox={onAnswerInInbox}
        />
        {proposals.length > 0 && (
          <section aria-label={t('Proposals')} className="flex flex-col gap-2">
            <h3 className="sr-only">{t('Proposals')}</h3>
            <ul className="flex flex-col gap-2">
              {proposals.map((proposal) => (
                <ProposalCard
                  key={proposal.id}
                  proposal={proposal}
                  teamId={teamId}
                  refresh={refresh}
                  onOpenSession={onOpenSession}
                />
              ))}
            </ul>
          </section>
        )}
        {showAutonomyInline && autonomy && (
          <div className="rounded-xl border border-line-control/70 bg-surface-raised p-3.5">
            <AutonomyPanel
              autonomy={autonomy}
              teamId={teamId}
              userId={userId}
              onOpenSession={onOpenSession}
            />
          </div>
        )}
        {showAutopilotInline && (
          <div className="rounded-xl border border-line-control/70 bg-surface-raised p-3.5">
            <AutopilotPanel teamId={teamId} userId={userId} onOpenSession={onOpenSession} />
          </div>
        )}
      </div>
    </section>
  )
}
