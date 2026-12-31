import { CircleCheck, CircleHelp, CircleX, Eye } from 'lucide-react'

import { t } from '../../i18n/index.ts'

import { serviceName, serviceReason, serviceState } from './services.ts'

import type { DestinationServices, ServiceState } from './services.ts'

const ICONS = {
  available: [CircleCheck, 'text-status-success'],
  read_only: [Eye, 'text-secondary'],
  unavailable: [CircleX, 'text-status-danger'],
  unverified: [CircleHelp, 'text-status-warning'],
} satisfies Record<ServiceState, unknown>

const KINDS = ['connection', 'skill', 'computer'] as const
const titleOf = (kind: (typeof KINDS)[number]) =>
  kind === 'connection' ? t('Connections') : kind === 'skill' ? t('Skills') : t('Computer')

/** What keeps working on the destination, each state in words and never by color alone. */
export function DestinationServicesList({
  target,
  services,
  changed,
}: {
  target: string
  services: DestinationServices
  changed?: boolean
}) {
  return (
    <section className="mt-3" aria-label={t('What works on {name}', { name: target })}>
      <p className="font-medium text-main">{t('What works on {name}', { name: target })}</p>
      {changed && (
        <p role="status" className="mt-1 text-status-warning">
          {t('What works there changed. Check the list before moving.')}
        </p>
      )}
      <div
        tabIndex={0}
        role="group"
        aria-label={t('What works on {name}', { name: target })}
        className="-mx-2 mt-1 max-h-64 space-y-3 overflow-y-auto rounded-md px-2 py-1.5 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-line-focus"
      >
        {KINDS.map((kind) => {
          const items = services.items.filter((item) => item.kind === kind)

          if (!items.length) return null

          return (
            <div key={kind}>
              <p className="text-xs text-tertiary">{titleOf(kind)}</p>
              <ul className="mt-1 space-y-1.5">
                {items.map((item) => {
                  const [Icon, color] = ICONS[item.state]
                  const reason = serviceReason(item)

                  return (
                    <li key={item.key} className="flex items-start gap-2">
                      <Icon aria-hidden className={`mt-0.5 size-4 shrink-0 ${color}`} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap justify-between gap-x-3">
                          <span className="min-w-0 break-words text-main" dir="auto">
                            {serviceName(item)}
                          </span>
                          <span>{serviceState(item.state)}</span>
                        </div>
                        {reason && <p className="text-xs text-tertiary">{reason}</p>}
                      </div>
                    </li>
                  )
                })}
              </ul>
            </div>
          )
        })}
      </div>
    </section>
  )
}
