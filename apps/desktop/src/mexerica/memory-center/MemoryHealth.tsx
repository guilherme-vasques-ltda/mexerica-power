import { StatusBadge } from '../../components/StatusBadge'
import { t } from '../../i18n'

import type { HealthTone } from '../../lib/k8sHealth'
import type { Preferences, SemanticStatus } from './contract'

type State = { tone: HealthTone; label: string; description: string }

function searchState(status: SemanticStatus): State | undefined {
  switch (status) {
    case 'ready':
      return {
        tone: 'success',
        label: t('Working normally'),
        description: t('Bots find memories even when you use different words.'),
      }
    case 'loading':
      return {
        tone: 'neutral',
        label: t('Getting ready'),
        description: t('Until it is ready, Bots only find memories with matching words.'),
      }
    case 'off':
      return {
        tone: 'neutral',
        label: t('Off on this server'),
        description: t('Bots only find memories with matching words.'),
      }
    case 'failed':
      return {
        tone: 'warning',
        label: t('Unavailable right now'),
        description: t('Until it is back, Bots only find memories with matching words.'),
      }
    default:
      return undefined
  }
}

type Props = { status?: SemanticStatus } & Pick<Preferences, 'shelfLife' | 'checks'>

function ChecksBadge({ stale }: { stale: number }) {
  if (!stale) return <StatusBadge status={t('Nothing to check')} tone="success" />

  return <StatusBadge status={t('To check: {count}', { count: stale })} tone="warning" />
}

/** Older servers report neither, and a newer one may add states: hide what is unknown. */
export function MemoryHealth({ status, shelfLife, checks }: Props) {
  const search = status && searchState(status)

  if (!search && !shelfLife) return null

  return (
    <section className="space-y-2">
      <h3 className="font-semibold">{t('Memory health')}</h3>
      <div className="divide-y divide-line-control/60 rounded-xl border border-line-control/60 px-4">
        {search && (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
            <div className="min-w-0 space-y-1">
              <h4 className="font-semibold">{t('Search by meaning')}</h4>
              <p className="text-secondary">{search.description}</p>
            </div>
            <StatusBadge status={search.label} tone={search.tone} />
          </div>
        )}
        {shelfLife && (
          <div className="space-y-1 py-3">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              <h4 className="font-semibold">{t('When to check')}</h4>
              {checks && <ChecksBadge stale={checks.stale} />}
            </div>
            <p className="text-secondary">
              {t(
                'Facts ask for a check after {fact} days, files after {artifact} and episodes after {episode}. Preferences, rules and memories included in your profile never do. Nothing is deleted on its own.',
                {
                  fact: String(shelfLife.fact),
                  artifact: String(shelfLife.artifact),
                  episode: String(shelfLife.episode),
                },
              )}
            </p>
          </div>
        )}
      </div>
    </section>
  )
}
