// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { openInApp } from '../../app/workspace/openInApp'
import { t } from '../../i18n'
import { emptyNavigation, pageLocationForNavigation } from '../../lib/appRoutes'

import { stepStatusText, safePluginLink, stepLabel } from './model'

import type { Plan } from './contract'

/** Plugins shows receipts; editing and confirmation stay in the private chat. */
function PluginTask({ plan, onOpen }: { plan: Plan; onOpen: () => void }) {
  return (
    <article className="plugin-service">
      <header className="flex items-center justify-between gap-4">
        <h3 className="font-medium">{plan.project}</h3>
        <button className="plugin-button" onClick={onOpen}>
          {plan.state === 'draft' ? t('Review in private chat') : t('Open private chat')}
        </button>
      </header>
      <ol className="space-y-3">
        {plan.steps.map((step, index) => {
          const link = safePluginLink(step.remote?.url)

          return (
            <li key={index} className="flex flex-wrap justify-between gap-2 text-sm">
              <span>
                {stepLabel(step.label)} · {stepStatusText(step)}
              </span>
              {link && (
                <a className="underline" href={link} target="_blank" rel="noreferrer">
                  {t('Open in service')} ↗
                </a>
              )}
            </li>
          )
        })}
      </ol>
    </article>
  )
}

export function RecentTasks({ teamId, plans }: { teamId: string; plans: Plan[] }) {
  if (!plans.length) return null
  const open = (sessionId: string) =>
    openInApp(
      pageLocationForNavigation(
        emptyNavigation({ kind: 'team', teamId }, 'team.agent', { agentSessionId: sessionId }),
      ).href,
    )

  return (
    <section className="space-y-4" aria-label={t('Recent tasks')}>
      <h2 className="plugin-group-title">{t('Recent tasks')}</h2>
      {plans.slice(0, 20).map((plan) => (
        <PluginTask key={plan.id} plan={plan} onOpen={() => open(plan.sessionId)} />
      ))}
    </section>
  )
}
