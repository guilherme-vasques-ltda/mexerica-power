import { t } from '../../i18n'

import { captainAttention } from './personal-capy-attention'
import { lastUpdated } from './personal-capy-text'

import type { CaptainAttention } from './personal-capy-attention'
import type { CapyHealth } from './personal-capy-health'
import type { Captain } from './personal-capy-queries'

/** The words for who waits on the person; nothing when the data does not say someone does. */
export function needsYouText(attention: CaptainAttention) {
  if (attention.kind === 'person') return t('Needs you')
  if (attention.kind !== 'crew-person') return undefined

  return attention.count === 1
    ? t('1 job needs you')
    : t('{count} jobs need you', { count: attention.count })
}

export const captainNeedsYou = (captain: Captain) => needsYouText(captainAttention(captain))

export type RowMark = { label: string; stale?: boolean; hint: string }

/** A row's mark: who waits on the person, unless the read that feeds the row has failed since. */
export function rowMark(needs: string | undefined, health: CapyHealth): RowMark | undefined {
  if (!needs) return
  const { kind } = captainAttention({ status: 'waiting' }, undefined, health)

  if (kind === 'no-access') return
  if (kind !== 'stale') return { label: needs, hint: needs }
  const label = t('Not updated')
  const last = health.lastSuccessAt && lastUpdated(health.lastSuccessAt)

  return { label, stale: true, hint: last ? `${label} · ${last}` : label }
}
