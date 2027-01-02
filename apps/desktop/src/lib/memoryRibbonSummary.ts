import { t } from '../i18n/index.ts'
import { plural } from '../i18n/plural.ts'

// Verified-use count for ONE section, counted from the very entries that
// section lists. Counting turn-wide instead lets a row that lists five
// memories report "used 9" — the other section's verdicts measured against
// this one's denominator, and a header that contradicts the badges under it.
export function appliedCount(
  entries: readonly { id: string }[],
  tiers: Readonly<Record<string, string>>,
): number {
  return entries.filter((e) => tiers[e.id] === 'applied').length
}

export type ProvenanceSummaryInput = {
  automatic: boolean
  indexRide: boolean
  usedCount: number
  loadedCount: number
  recalledCount: number
}

const recalled = (n: number) =>
  plural(
    n,
    () => t('Recalled {n} memory', { n }),
    () => t('Recalled {n} memories|few', { n }),
    () => t('Recalled {n} memories', { n }),
  )
const shown = (n: number) =>
  plural(
    n,
    () => t('{n} memory shown', { n }),
    () => t('{n} memories shown|few', { n }),
    () => t('{n} memories shown', { n }),
  )
const loaded = (n: number) =>
  plural(
    n,
    () => t('{n} memory loaded', { n }),
    () => t('{n} memories loaded|few', { n }),
    () => t('{n} memories loaded', { n }),
  )
const searched = (n: number) =>
  plural(
    n,
    () => t('{n} memory loaded via search', { n }),
    () => t('{n} memories loaded via search|few', { n }),
    () => t('{n} memories loaded via search', { n }),
  )

export const lookedUpSummary = (n: number) =>
  plural(
    n,
    () => t('Looked up {n} memory', { n }),
    () => t('Looked up {n} memories|few', { n }),
    () => t('Looked up {n} memories', { n }),
  )

// Settled wording ladder for the provenance ribbon. Automatic mode: the recall
// count of the turn, plus the used count when there is one. Index-ride/legacy
// modes keep their original shown/loaded framing.
export function provenanceSummary({
  automatic,
  indexRide,
  usedCount,
  loadedCount,
  recalledCount,
}: ProvenanceSummaryInput): string {
  if (automatic) {
    // Reads as the step it is — the first thing the turn did, above the tool
    // rows — so it stays in the same "action, then result" voice as they do.
    if (usedCount > 0)
      return `${recalled(recalledCount)} · ${t('used {n}|memory', { n: usedCount })}`

    return recalled(recalledCount)
  }
  if (recalledCount > 0 && !indexRide) {
    const extra = loadedCount > 0 ? ` · ${t('{n} loaded|memory', { n: loadedCount })}` : ''

    return `${shown(recalledCount)}${extra}`
  }

  return recalledCount > 0 ? loaded(loadedCount) : searched(loadedCount)
}
