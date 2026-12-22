import { StatusBadge } from '../../components/StatusBadge'
import { t } from '../../i18n'

import type { HealthTone } from '../../lib/k8sHealth'
import type { SemanticStatus } from './contract'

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

/** Older servers do not report a status, and a newer one may add states: show nothing then. */
export function MemoryHealth({ status }: { status?: SemanticStatus }) {
  const state = status && searchState(status)

  if (!state) return null

  return (
    <section className="space-y-2">
      <h3 className="font-semibold">{t('Memory health')}</h3>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl border border-line-control/60 px-4 py-3">
        <div className="min-w-0 space-y-1">
          <h4 className="font-semibold">{t('Search by meaning')}</h4>
          <p className="text-secondary">{state.description}</p>
        </div>
        <StatusBadge status={state.label} tone={state.tone} />
      </div>
    </section>
  )
}
