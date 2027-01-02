import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'

import { useCapy, useCapyPages } from './personal-capy-queries'
import { PageActions, QueryState } from './PersonalCapyStates'

import type { Catalog, Scope } from './personal-capy-queries'

export function CaptainPicker({
  scope,
  data,
  chosen,
  pending,
  choose,
}: {
  scope: Scope
  data: Extract<Catalog, { connected: true }>
  chosen: readonly string[]
  pending: boolean
  choose: (captain: string, selected: boolean) => void
}) {
  const pages = useCapyPages()
  const op = { kind: 'capy-captains', revision: data.revision, cursor: pages.cursor } as const
  const query = useCapy<Catalog>(pages.cursor ? scope : null, op)
  const current = pages.cursor
    ? query.isSuccess && query.data.connected
      ? query.data
      : null
    : data

  return (
    <>
      <p className="text-secondary">{t('Choose up to 10 Captains for the sidebar.')}</p>
      <p className="text-secondary">
        {t('Your selection lasts until you close the app or switch connections.')}
      </p>
      {!current ? (
        <QueryState query={query} scope={scope} op={op} />
      ) : (
        current.items.length === 0 && (
          <p className="text-secondary">
            {pages.cursor || current.cursor
              ? t('No results')
              : t('No Captains in this Capy account yet. Create one in Capy, then come back.')}
          </p>
        )
      )}
      <div className="divide-y divide-line-control">
        {current?.items.map((captain) => {
          const selected = chosen.includes(captain.id)

          return (
            <div key={captain.id} className="flex items-center justify-between gap-3 py-2.5">
              <span className="min-w-0">
                <span dir="auto" className="block wrap-anywhere font-medium text-main">
                  {captain.name || 'Capy'}
                </span>
                {captain.description && (
                  <span dir="auto" className="block wrap-anywhere text-secondary">
                    {captain.description}
                  </span>
                )}
              </span>
              <Switch
                checked={selected}
                disabled={pending || (!selected && chosen.length >= 10)}
                label={captain.name || 'Capy'}
                onChange={(checked) => choose(captain.id, checked)}
              />
            </div>
          )
        })}
      </div>
      <PageActions pages={pages} next={current?.cursor ?? null} />
    </>
  )
}
