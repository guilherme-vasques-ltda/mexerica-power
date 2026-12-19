// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../i18n'

import { statusText, safePluginLink, stepLabel } from './model'

import type { Plan } from './contract'

/** Plugins shows receipts; editing and confirmation stay in the private chat. */
export function PluginTask({ plan, onOpen }: { plan: Plan; onOpen: () => void }) {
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
                {stepLabel(step.label)} · {statusText[step.status]}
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
