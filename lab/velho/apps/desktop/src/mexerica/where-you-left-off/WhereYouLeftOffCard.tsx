import { History, X } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { relativeTimeFromNow } from '../../components/agent/panel/textUtils'
import { t } from '../../i18n'
import { summaryLabel, voucherLabel } from '../bot-plan/labels'
import { planProgress } from '../bot-plan/plan'

import { FreshPulls } from './FreshPulls'

import type { PlanSnapshot } from '../bot-plan/plan'
import type { PullsOf } from './FreshPulls'
import type { Brief } from './rule'
import type { ReactNode } from 'react'

/** The Bot's own checklist, from a message that arrived since. */
export type FreshSteps = PlanSnapshot & { at: number }

export type WhereYouLeftOffFacts = {
  brief: Brief
  /** Replies of a Task, or messages of a chat where others write too. */
  replies: boolean
  files?: number
  steps?: FreshSteps
  /** The conversation whose pull requests are told. */
  pulls?: PullsOf
  /** Everything waiting is a permission to give, not a question to answer. */
  approvals?: boolean
  onFirstFresh: () => void
  onAsk: () => void
  onDismiss: () => void
}

function freshLabel({ fresh, more }: Brief, replies: boolean): string {
  const n = more ? `${String(fresh.length)}+` : fresh.length

  if (fresh.length === 1 && !more) return replies ? t('1 new reply') : t('1 new message')

  return replies ? t('{n} new replies', { n }) : t('{n} new messages', { n })
}

const fileLabel = (count: number) =>
  count === 1 ? t('1 file changed') : t('{count} files changed', { count })

function askLabel(count: number, approvals: boolean): string {
  if (approvals)
    return count === 1
      ? t('1 request waiting for your decision')
      : t('{count} requests waiting for your decision', { count })

  return count === 1
    ? t('1 question waiting for you')
    : t('{count} questions waiting for you', { count })
}

/** Done steps only, with who says so and when: the app vouches only when it checked every one. */
function stepsLabel({ items, at, partial }: FreshSteps): string | null {
  const progress = planProgress(items, partial)

  if (partial) return summaryLabel(progress)
  if (!progress.done) return null
  const done = items.filter(({ status }) => status === 'completed')
  const checked = done.every((item) => item.checked) ? done[0]?.checked : undefined

  return [
    summaryLabel(progress),
    voucherLabel(checked),
    ...(at ? [relativeTimeFromNow(new Date(at).toISOString())] : []),
  ].join(' · ')
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-baseline gap-2">
      <dt className="w-24 shrink-0 text-tertiary">{label}</dt>
      <dd className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">{children}</dd>
    </div>
  )
}

/** What changed while the person was away, above the message box. It never takes the focus. */
export function WhereYouLeftOffCard({
  brief,
  replies,
  files = 0,
  steps,
  pulls,
  approvals = false,
  onFirstFresh,
  onAsk,
  onDismiss,
}: WhereYouLeftOffFacts) {
  const done = steps && stepsLabel(steps)

  return (
    <section
      data-composer-overlay=""
      aria-label={t('Where you left off')}
      className="mx-4 mb-1.5 rounded-xl border border-line-control/60 bg-surface-raised py-1.5 ps-3 pe-1 text-xs leading-5"
    >
      <div className="flex items-center gap-2">
        <History aria-hidden className="size-3.5 shrink-0 text-tertiary" />
        <h3 className="min-w-0 flex-1 truncate font-medium text-main">{t('Where you left off')}</h3>
        <IconButton size="sm" label={t('Dismiss')} icon={<X />} onClick={onDismiss} />
      </div>
      <dl className="flex flex-col gap-0.5 pb-0.5 pe-2 text-secondary">
        {brief.asked && (
          <Row label={t('You asked')}>
            <span className="min-w-0 truncate" title={brief.asked}>
              {brief.asked}
            </span>
          </Row>
        )}
        {brief.fresh.length > 0 && (
          <Row label={t('Since then')}>
            <span>
              {[freshLabel(brief, replies), ...(files ? [fileLabel(files)] : [])].join(' · ')}
            </span>
            <Button variant="ghost" size="xs" className="text-link" onClick={onFirstFresh}>
              {t('Go to the first one')}
            </Button>
            {done && <span className="w-full">{done}</span>}
            {pulls && <FreshPulls {...pulls} />}
          </Row>
        )}
        {brief.asks > 0 && (
          <Row label={t('Needs you')}>
            <span className="text-main">{askLabel(brief.asks, approvals)}</span>
            <Button variant="ghost" size="xs" className="text-link" onClick={onAsk}>
              {t('Show')}
            </Button>
          </Row>
        )}
      </dl>
    </section>
  )
}
