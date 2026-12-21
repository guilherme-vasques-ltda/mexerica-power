import { useState, useSyncExternalStore } from 'react'

import { readCapabilities } from '../../../shared/mexerica/bot-bridge-capabilities'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { useSharedTaskScope } from '../shared-tasks/useSharedTasks'

import { useCapy, useCapyPages } from './personal-capy-queries'
import { capyConnectionState, subscribeCapyConnection } from './personal-capy-session'
import { CapyHistory, OpenCapy } from './PersonalCapyDetails'
import { PageActions, QueryState } from './PersonalCapyStates'

import type { Catalog, Scope } from './personal-capy-queries'

export function PersonalCapy({ teamId, active = true }: { teamId: string; active?: boolean }) {
  const taskScope = useSharedTaskScope(teamId)
  const change = useSyncExternalStore(
    subscribeCapyConnection,
    capyConnectionState,
    capyConnectionState,
  )
  const scope = taskScope && { ...taskScope, connectionVersion: change.version }
  const capability = useCapy<unknown>(
    scope,
    { kind: 'capabilities' },
    false,
    active && !change.pending,
  )
  const supported = capability.isSuccess && readCapabilities(capability.data).personalCapy === 2

  if (!scope || change.pending || (capability.isSuccess && !supported)) return null
  if (active && capability.isError)
    return (
      <div className="px-2 py-2">
        <QueryState query={capability} server />
      </div>
    )

  return (
    <CapySidebar
      key={`${scope.teamId}:${scope.userId}:${scope.epoch}:${scope.connectionVersion}`}
      scope={scope}
      active={active && supported}
    />
  )
}

function CapySidebar({ scope, active }: { scope: Scope; active: boolean }) {
  const catalog = useCapy<Catalog>(scope, { kind: 'capy-captains' }, true, active)
  const [manage, setManage] = useState(false)
  const data = catalog.isSuccess && catalog.data.connected ? catalog.data : null

  if (!data && !active) return null

  return (
    <section hidden={!active} className="shrink-0 space-y-1 px-2 py-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[12px] font-medium text-secondary">{t('Capy Captains')}</h3>
        <Button size="xs" variant="ghost" onClick={() => setManage(true)}>
          {t('Manage')}
        </Button>
      </div>
      {data ? (
        <ConnectedCapy
          key={data.revision}
          scope={scope}
          active={active}
          data={data}
          manage={manage}
          close={() => setManage(false)}
        />
      ) : (
        active &&
        manage && (
          <Modal open title={t('Capy Captains')} width={540} onClose={() => setManage(false)}>
            <div className="space-y-3 px-5 pb-5 text-[13px]">
              {catalog.isSuccess ? (
                <p className="text-secondary">{t('Connect Capy from the New menu.')}</p>
              ) : (
                <QueryState query={catalog} />
              )}
            </div>
          </Modal>
        )
      )}
    </section>
  )
}

function ConnectedCapy({
  scope,
  active,
  data,
  manage,
  close,
}: {
  scope: Scope
  active: boolean
  data: Extract<Catalog, { connected: true }>
  manage: boolean
  close: () => void
}) {
  const [ids, setIds] = useState<string[]>([])
  const [opened, setOpened] = useState<string>()
  const pins = useCapy<Catalog>(
    scope,
    {
      kind: 'capy-captains',
      pinned: ids,
      revision: data.revision,
    },
    true,
    active && ids.length > 0,
  )
  const visible = pins.isSuccess && pins.data.connected ? pins.data.chosen : []
  const current = visible.find((item) => item.id === opened)

  return (
    <>
      {visible.map((captain) => (
        <Button
          key={captain.id}
          size="sm"
          variant="ghost"
          className="w-full justify-start"
          aria-label={captain.name || 'Capy'}
          onClick={() => setOpened(captain.id)}
        >
          <span dir="auto" className="truncate">
            {captain.name || 'Capy'}
          </span>
          <span aria-hidden className="ms-auto text-[11px] text-tertiary">
            Capy
          </span>
        </Button>
      ))}
      {active && opened && (
        <Modal
          open
          title={current?.name || 'Capy'}
          width={640}
          onClose={() => setOpened(undefined)}
        >
          {current?.history ? (
            <CapyHistory
              key={`${data.revision}:${current.id}`}
              scope={scope}
              captain={current}
              revision={data.revision}
            />
          ) : (
            <div className="space-y-3 px-5 pb-5 text-[13px] text-secondary">
              <p role="status">{t('No access')}</p>
              <OpenCapy />
            </div>
          )}
        </Modal>
      )}
      {active && manage && (
        <Modal open title={t('Capy Captains')} width={540} onClose={close}>
          <div className="space-y-3 px-5 pb-5 text-[13px]">
            <CaptainPicker
              scope={scope}
              data={data}
              chosen={visible.map((item) => item.id)}
              pending={ids.length > 0 && pins.isPending}
              choose={(captain, selected) => {
                const valid = visible.map((item) => item.id)

                setIds(
                  selected
                    ? [...valid, captain].slice(0, 10)
                    : valid.filter((id) => id !== captain),
                )
              }}
            />
          </div>
        </Modal>
      )}
    </>
  )
}

function CaptainPicker({
  scope,
  data,
  chosen,
  pending,
  choose,
}: {
  scope: Scope
  data: Extract<Catalog, { connected: true }>
  chosen: string[]
  pending: boolean
  choose: (captain: string, selected: boolean) => void
}) {
  const pages = useCapyPages()
  const query = useCapy<Catalog>(pages.cursor ? scope : null, {
    kind: 'capy-captains',
    revision: data.revision,
    cursor: pages.cursor,
  })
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
        <QueryState query={query} />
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
