// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { Brain, ChevronRight, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'

import { t } from '../../../i18n'
import { appliedCount, provenanceSummary } from '../../../lib/memoryRibbonSummary'
import { MemoryEntryRow } from '../../../mexerica/memory-provenance/MemoryEntryRow'
import { useLiveMemories } from '../../../mexerica/memory-provenance/useLiveMemories'

import { disclosureControlClass } from './partChrome'
import { fetchSessionTiers } from './sessionTiers'

import type { MemoryProvenancePart, Part } from './parts'
import type { ReactNode } from 'react'

export function MemoryProvenancePartView({
  part,
  teamId,
  section = 'recalled',
}: {
  part: MemoryProvenancePart | Extract<Part, { type: 'data-personal-memory-recall' }>
  teamId?: string
  // A turn touches memory at two different moments, so one part renders in two
  // places: what recall put in front of the model before the turn started
  // (above the work), and what the agent went and looked up while working
  // (below it, next to what the turn learned). Splitting them is the whole
  // point — merged into one row they read as if they happened together.
  section?: 'recalled' | 'lookedUp'
}) {
  if (part.type === 'data-personal-memory-recall') {
    return (
      <div className="my-1.5 text-[12px] text-secondary">
        <MemoryLineHeader
          label={t('I couldn’t look up your personal memories this time.')}
          open={false}
          expandable={false}
        />
      </div>
    )
  }

  return <MemoryProvenanceEntries part={part} teamId={teamId} section={section} />
}

function MemoryProvenanceEntries({
  part,
  teamId,
  section,
}: {
  part: MemoryProvenancePart
  teamId?: string
  section: 'recalled' | 'lookedUp'
}) {
  const [open, setOpen] = useState(false)
  // Track A tier per memory for THIS turn ('applied' | 'fetched' | …). Fetched
  // on expand for badges; ALSO fetched eagerly for every automatic frame,
  // because the tiers decide how the ribbon settles its wording: used
  // (verified) / recalled count. The delayed retry lets the post-hoc
  // judge land first.
  const [tiers, setTiers] = useState<Record<string, string>>({})
  const automatic = part.deliveryMode === 'automatic'
  const loadedCount = part.fetchedIds.length || part.fetchedCount
  const needEagerTiers = automatic

  useEffect(() => {
    if (!part.turnKey) return
    if (!open && !needEagerTiers) return
    let cancelled = false
    let retry: number | null = null
    const turnKey = part.turnKey
    const hasVerdict = (t: Record<string, string>) =>
      Object.values(t).some((v) => v === 'applied' || v === 'considered' || v === 'not_applicable')

    // Fetch immediately (shared per-session cache) so a conversation opened
    // from HISTORY settles its wording at once. Only a RECENT turn can still
    // be waiting on its verdict (judge lands seconds after the stream
    // closes) — that case gets exactly one delayed retry. Old verdict-less
    // turns (judge disabled) must not retry: with history that would be
    // every ribbon.
    void fetchSessionTiers(part.sessionId, teamId)
      .then((byTurn) => {
        if (cancelled) return
        const mine = byTurn.get(turnKey) ?? {}

        setTiers(mine)
        const ageMs = Date.now() - new Date(part.createdAt).getTime()

        if (!hasVerdict(mine) && Number.isFinite(ageMs) && ageMs < 10 * 60 * 1000) {
          retry = window.setTimeout(() => {
            void fetchSessionTiers(part.sessionId, teamId, { fresh: true })
              .then((b) => {
                if (!cancelled) setTiers(b.get(turnKey) ?? {})
              })
              .catch(() => {})
          }, 12_000)
        }
      })
      .catch(() => {}) // badges/wording are best-effort decoration

    return () => {
      cancelled = true
      if (retry) window.clearTimeout(retry)
    }
  }, [open, needEagerTiers, part.turnKey, part.sessionId, part.createdAt, teamId])
  // Injection/summary delivery rides the ENTIRE index along on every turn —
  // rendering that as "N memories shown" is constant noise (the same ~40
  // every time) and reads as "the answer used 40 memories". Only automatic
  // mode's query-selected recall earns the "shown" framing; for index-ride
  // modes the honest per-turn signal is what the agent actually loaded.
  // Legacy frames without deliveryMode keep the old rendering.
  const indexRide = part.deliveryMode != null && part.deliveryMode !== 'automatic'
  // Two sections: what turn-start recall put in front of the model, and what
  // the agent looked up itself with memory_get/search during the turn
  // (deduped against recall).
  const { recalledEntries, lookedUpEntries } = useMemo(() => {
    const recalled = indexRide
      ? []
      : [
          ...part.personalIds.map((id) => ({ id, scope: 'personal' as const })),
          ...part.teamIds.map((id) => ({ id, scope: 'team' as const })),
        ]
    // Fetched-only items join the expandable list when the frame carries
    // their scope (older persisted frames don't — those stay count-only).
    const seen = new Set(recalled.map((e) => e.id))
    const lookedUp = [
      ...(part.fetchedPersonalIds ?? []).map((id) => ({ id, scope: 'personal' as const })),
      ...(part.fetchedTeamIds ?? []).map((id) => ({ id, scope: 'team' as const })),
    ].filter((e) => !seen.has(e.id))

    return { recalledEntries: recalled, lookedUpEntries: lookedUp }
  }, [indexRide, part.personalIds, part.teamIds, part.fetchedPersonalIds, part.fetchedTeamIds])
  const entries = useMemo(
    () => [...recalledEntries, ...lookedUpEntries],
    [recalledEntries, lookedUpEntries],
  )
  const recalledCount = part.personalIds.length + part.teamIds.length

  const live = useLiveMemories(entries, teamId, open)

  if (recalledCount === 0 && part.fetchedCount === 0) return null
  // Index-ride turn with nothing actually loaded: nothing honest to say.
  if (indexRide && loadedCount === 0) return null
  // Frames too old to carry scope leave nothing to list.
  // Each moment shows only its own memories, and counts only those — the two
  // rows sit far apart in the transcript, so a merged count in either place
  // would not match the list under it.
  const shown = section === 'lookedUp' ? lookedUpEntries : recalledEntries

  if (shown.length === 0) return null
  const expandable = shown.length > 0
  // Honest split (ADR-0007 item 5): shown = what rode the prompt; loaded =
  // what the model actually pulled with memory_get (loadedCount computed
  // above, next to the tier effect that depends on it); used = what the
  // post-hoc judge confirmed the answer built on — counted over `shown`, so
  // the header can never outrun the badges listed beneath it.
  const usedCount = appliedCount(shown, tiers)
  const summary =
    section === 'lookedUp'
      ? shown.length === 1
        ? t('Looked up 1 memory')
        : t('Looked up {n} memories', { n: shown.length })
      : provenanceSummary({
          automatic,
          indexRide,
          usedCount,
          loadedCount,
          recalledCount: automatic ? shown.length || recalledCount : recalledCount,
        })

  return (
    <div className="my-1.5 text-[12px] text-tertiary">
      <MemoryLineHeader
        label={summary}
        open={open}
        expandable={expandable}
        onToggle={() => setOpen((v) => !v)}
      />
      <div
        className={clsx(
          'grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none',
          open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
        )}
      >
        <div className="overflow-hidden" inert={!open}>
          <div className="pt-1.5 ms-5 flex flex-col gap-0.5">
            {shown.map((e) => (
              <MemoryEntryRow
                key={e.id}
                entry={e}
                label={part.labels?.[e.id]}
                match={part.matchedBy?.[e.id]}
                live={live[e.id]}
              >
                {tiers[e.id] === 'applied' && (
                  <span className="shrink-0 rounded px-1.5 py-px text-[11px] font-medium bg-status-success/10 text-status-success">
                    {t('✓ used')}
                  </span>
                )}
                {tiers[e.id] === 'fetched' && (
                  <span className="shrink-0 rounded border border-line-control px-1.5 py-px text-[11px] text-tertiary">
                    {t('opened')}
                  </span>
                )}
              </MemoryEntryRow>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

// Shared header row for the transcript's memory disclosure lines (provenance
// ribbon + learned chip) so they stay visually identical by construction:
// brain icon, count-first label, always-visible chevron that rotates open.
export function MemoryLineHeader({
  label,
  open,
  expandable,
  errored,
  onToggle,
}: {
  label: ReactNode
  open: boolean
  expandable: boolean
  errored?: boolean
  onToggle?: () => void
}) {
  const inner = (
    <>
      {errored ? (
        <X aria-hidden="true" className="w-3.5 h-3.5 flex-shrink-0 text-error" strokeWidth={2.2} />
      ) : (
        <Brain aria-hidden="true" className="w-3.5 h-3.5 flex-shrink-0" strokeWidth={1.6} />
      )}
      <span className={clsx('text-start', expandable && 'truncate')}>{label}</span>
      {expandable && (
        <ChevronRight
          className={clsx(
            'w-3.5 h-3.5 flex-shrink-0 transition-transform motion-reduce:transition-none',
            open && 'rotate-90',
          )}
          strokeWidth={1.6}
        />
      )}
    </>
  )

  return expandable ? (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className={clsx(
        disclosureControlClass,
        'flex items-center gap-1.5 max-w-full transition-colors',
        errored ? 'text-error' : 'hover:text-secondary',
      )}
    >
      {inner}
    </button>
  ) : (
    <div className="flex items-center gap-1.5">{inner}</div>
  )
}
