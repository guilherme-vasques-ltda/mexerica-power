import { ChevronRight } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { SectionHeader } from '../../views/settings/shared'

import { cardName } from './cardName'
import { ProviderLogo } from './logos/ProviderLogo'
import { PlanRuntimeCards } from './PlanRuntimeCards'

import type { LocalEngine } from '../engine/contract'
import type { ReactNode } from 'react'

type Profile = LocalEngine['profiles'][number]

/** The first page of Connect your AI: every connection this computer has, each opening its page. */
export function ConnectionList({
  profiles,
  confirmed,
  pending,
  enabled,
  showPlans,
  teamId,
  saving,
  bare,
  empty,
  notice,
  onAdd,
  onOpen,
}: {
  profiles: Profile[]
  confirmed: Profile[]
  pending: boolean
  enabled: boolean
  showPlans: boolean
  teamId?: string
  saving: boolean
  bare: boolean
  empty: boolean
  notice: ReactNode
  onAdd: () => void
  onOpen: (profile: Profile) => void
}) {
  const rows = [...profiles].sort(
    (a, b) => a.card.localeCompare(b.card) || (a.number ?? 1) - (b.number ?? 1),
  )

  return (
    <>
      {!bare && (
        <SectionHeader
          title={t('Connect your AI')}
          description={t(
            'Pick an AI and paste its key. Your Bots on this computer can then use it. The key is tested before it is saved and kept only in this computer’s secure credential store.',
          )}
        />
      )}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-main">{t('Your connections')}</h2>
          {(enabled || showPlans) && (
            <Button size="sm" type="button" disabled={saving} onClick={onAdd}>
              {t('Add connection')}
            </Button>
          )}
        </div>
        {notice}
        {enabled && rows.length > 0 && (
          <ul
            aria-label={t('Connections')}
            className="divide-y divide-line-control overflow-hidden rounded-lg border border-line-control"
          >
            {rows.map((row) => {
              const ready = confirmed.includes(row) || (pending && row.ready)
              const count = row.models?.length ?? 0
              const served =
                count === 1 ? t('Serves 1 model') : t('Serves {count} models', { count })

              return (
                <li key={row.instanceId}>
                  <button
                    type="button"
                    onClick={() => onOpen(row)}
                    className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-state-hover"
                  >
                    <ProviderLogo id={row.card} name={cardName(row.card)} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-main">
                        {row.label}
                      </span>
                      <span className="block truncate text-xs text-tertiary">
                        {[
                          ready ? undefined : t('Unavailable right now'),
                          row.label === cardName(row.card) ? undefined : cardName(row.card),
                          count > 0 ? served : undefined,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </span>
                    <ChevronRight className="h-4 w-4 text-tertiary" aria-hidden />
                  </button>
                </li>
              )
            })}
          </ul>
        )}
        {empty && <p className="text-xs text-secondary">{t('No AI connected with a key yet.')}</p>}
        {showPlans && <PlanRuntimeCards teamId={teamId} connected />}
      </div>
    </>
  )
}
