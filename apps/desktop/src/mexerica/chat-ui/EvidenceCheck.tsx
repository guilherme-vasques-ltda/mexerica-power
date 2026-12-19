import { evaluateEvidenceCheck } from '@mexerica/chat-ui'
import clsx from 'clsx'
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CircleDot,
  FileText,
  GitCompareArrows,
  HelpCircle,
  XCircle,
} from 'lucide-react'
import { useMemo, useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { formatAsOf } from './infoCardFormat'

import type {
  EvidenceCheckBlock,
  EvidenceDecision,
  EvidenceGapReason,
  EvidenceRelation,
  EvidenceSource,
  EvidenceSourceKind,
} from '@mexerica/chat-ui'

const DECISION_STYLE: Record<
  EvidenceDecision,
  { badge: string; border: string; icon: typeof CheckCircle2; label: () => string }
> = {
  supported: {
    badge: 'bg-status-success/10 text-status-success',
    border: 'border-l-status-success',
    icon: CheckCircle2,
    label: () => t('Confirmed|evidence'),
  },
  contested: {
    badge: 'bg-status-danger/10 text-status-danger',
    border: 'border-l-status-danger',
    icon: AlertTriangle,
    label: () => t('In conflict|evidence'),
  },
  refuted: {
    badge: 'bg-status-danger/10 text-status-danger',
    border: 'border-l-status-danger',
    icon: XCircle,
    label: () => t('Refuted|evidence'),
  },
  conditional: {
    badge: 'bg-status-warning/10 text-status-warning',
    border: 'border-l-status-warning',
    icon: CircleDot,
    label: () => t('Conditional|evidence'),
  },
  unknown: {
    badge: 'bg-surface-hover text-secondary',
    border: 'border-l-line-control',
    icon: HelpCircle,
    label: () => t('No proof|evidence'),
  },
}

const GAP_LABEL: Record<EvidenceGapReason, () => string> = {
  'no-evidence': () => t('No source found'),
  'need-two-sources': () => t('Fewer than 2 distinct sources to compare'),
  expired: () => t('Expired source'),
  'low-authority': () => t('Quoted channel note only'),
  conflict: () => t('Sources disagree'),
  'unverified-source': () => t('Source not verified in this conversation'),
}

const RELATION_LABEL: Record<EvidenceRelation, () => string> = {
  supports: () => t('Supports|evidence'),
  contradicts: () => t('Contradicts|evidence'),
  qualifies: () => t('Qualifies|evidence'),
}

const SOURCE_KIND_LABEL: Record<EvidenceSourceKind, () => string> = {
  wiki: () => t('Wiki'),
  notebook: () => t('Notebook'),
  project: () => t('Project'),
  document: () => t('Document'),
  web: () => t('Web'),
  quoted: () => t('Quoted note'),
}

function DecisionBadge({ decision }: { decision: EvidenceDecision }) {
  const style = DECISION_STYLE[decision]
  const Icon = style.icon

  return (
    <span
      className={clsx(
        'inline-flex shrink-0 items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium whitespace-nowrap',
        style.badge,
      )}
    >
      <Icon aria-hidden className="size-3" strokeWidth={2} />
      {style.label()}
    </span>
  )
}

function SourceList({ sources }: { sources: readonly EvidenceSource[] }) {
  return (
    <ul className="mt-2.5 space-y-1.5 border-t border-line-control pt-2.5">
      {sources.map((source) => (
        <li key={source.id} className="flex min-w-0 items-start gap-2 text-[12px] text-secondary">
          <FileText
            aria-hidden
            className="mt-0.5 size-3.5 shrink-0 text-tertiary"
            strokeWidth={2}
          />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <span className="font-medium text-main">
                [{source.id}] {source.title}
              </span>
              <span className="text-[11px] text-tertiary">{SOURCE_KIND_LABEL[source.kind]()}</span>
              {source.quoted && source.kind !== 'quoted' && (
                <span className="rounded bg-status-warning/10 px-1.5 py-0.5 text-[11px] text-status-warning">
                  {t('Quoted note')}
                </span>
              )}
              {source.expiresAt && (
                <span className="text-[11px] text-tertiary">
                  {t('Valid until {date}', { date: formatAsOf(source.expiresAt) })}
                </span>
              )}
            </div>
            {source.excerpt && (
              <p className="mt-0.5 line-clamp-2 text-[12px] text-tertiary">{source.excerpt}</p>
            )}
          </div>
        </li>
      ))}
    </ul>
  )
}

/**
 * evidence-check@1: displays per-claim confidence badges (Confirmed, In conflict, Conditional,
 * Refuted, No proof), detected gaps, and linked sources verified against the turn ledger.
 */
export function EvidenceCheck({ block }: { block: EvidenceCheckBlock }) {
  const [showSources, setShowSources] = useState(false)
  const nowIso = useMemo(() => new Date().toISOString(), [])
  const evaluated = useMemo(
    () => evaluateEvidenceCheck(block.props, { asOf: nowIso }),
    [block.props, nowIso],
  )
  const heading = evaluated.title ?? t('Evidence check')
  const sourceById = useMemo(
    () => new Map(evaluated.sources.map((source) => [source.id, source])),
    [evaluated.sources],
  )
  const gaps = evaluated.gaps ?? []
  const needsReview =
    evaluated.overall === 'contested' ||
    evaluated.overall === 'refuted' ||
    evaluated.overall === 'unknown'

  return (
    <section
      aria-label={heading}
      className="my-2 rounded-xl border border-line-control bg-surface-muted p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[14px] font-medium text-main">{heading}</h3>
            {evaluated.mode === 'compare' && (
              <span className="inline-flex items-center gap-1 rounded border border-line-control bg-surface-hover px-2 py-0.5 text-[11px] font-medium text-secondary">
                <GitCompareArrows aria-hidden className="size-3" strokeWidth={2} />
                {t('Comparing sources')}
              </span>
            )}
          </div>
          {evaluated.asOf && (
            <p className="mt-0.5 text-[12px] text-tertiary">
              {t('Checked as of {date}', { date: formatAsOf(evaluated.asOf) })}
            </p>
          )}
        </div>
        <DecisionBadge decision={evaluated.overall} />
      </div>

      <ul className="mt-3 divide-y divide-line-control border-t border-line-control">
        {evaluated.claims.map((claim) => {
          const decision = claim.decision ?? 'unknown'
          const style = DECISION_STYLE[decision]
          const refLabels = claim.evidence
            .map((ref) => {
              const source = sourceById.get(ref.sourceId)

              if (!source) return null

              return `${RELATION_LABEL[ref.relation]()}: [${String(source.id)}] ${source.title}`
            })
            .filter((label): label is string => Boolean(label))

          return (
            <li key={claim.id} className={clsx('border-l-[3px] py-2.5 pl-3', style.border)}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="min-w-0 flex-1 text-[13px] font-medium text-main">{claim.text}</p>
                <DecisionBadge decision={decision} />
              </div>
              {claim.note && <p className="mt-1 text-[12px] text-secondary">{claim.note}</p>}
              {refLabels.length > 0 && (
                <p className="mt-1 text-[11px] text-tertiary">{refLabels.join(' · ')}</p>
              )}
            </li>
          )
        })}
      </ul>

      {gaps.length > 0 && (
        <div className="mt-3 border-t border-status-warning/30 bg-status-warning/10 px-3 py-2">
          <p className="text-[12px] font-medium text-status-warning">{t('Points to review')}</p>
          <ul className="mt-1 space-y-0.5 text-[12px] text-secondary">
            {gaps.map((gap, index) => (
              <li key={`${gap.reason}-${String(index)}`}>
                {GAP_LABEL[gap.reason]()}: {gap.text}
              </li>
            ))}
          </ul>
        </div>
      )}

      {(evaluated.sources.length > 0 || needsReview) && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line-control pt-2.5">
          <span className="text-[12px] text-tertiary">
            {needsReview
              ? t('Review the sources before treating this as final.')
              : t('{count} source(s) checked', { count: evaluated.sources.length })}
          </span>
          {evaluated.sources.length > 0 && (
            <Button
              type="button"
              size="xs"
              variant="secondary"
              aria-expanded={showSources}
              onClick={() => setShowSources((open) => !open)}
            >
              {showSources ? (
                <>
                  <ChevronUp aria-hidden className="size-3" strokeWidth={2} />
                  {t('Hide sources')}
                </>
              ) : (
                <>
                  <ChevronDown aria-hidden className="size-3" strokeWidth={2} />
                  {t('View sources')}
                </>
              )}
            </Button>
          )}
        </div>
      )}

      {showSources && evaluated.sources.length > 0 && <SourceList sources={evaluated.sources} />}
    </section>
  )
}
