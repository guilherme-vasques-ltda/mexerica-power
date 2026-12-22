import { useState, useSyncExternalStore } from 'react'

import { readCapabilities } from '../../../shared/mexerica/bot-bridge-capabilities'
import { parseAtlasError } from '../../api/errors'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { useSharedTaskScope } from '../shared-tasks/useSharedTasks'

import { useCapy } from './personal-capy-queries'
import {
  capyConnectionState,
  subscribeCapyConnection,
  selectedCaptains,
  selectCaptain,
} from './personal-capy-session'
import { CapyConnection } from './PersonalCapyConnection'
import { CapyCrew } from './PersonalCapyCrew'
import { CapyHistory } from './PersonalCapyDetails'
import { CaptainPicker } from './PersonalCapyPicker'
import { CapyMark, QueryState } from './PersonalCapyStates'

import type { Catalog, Scope } from './personal-capy-queries'

type Props = { teamId: string; active?: boolean; tasks?: boolean; onClose?: () => void }

export function PersonalCapy({ teamId, active = true, tasks, onClose }: Props) {
  const taskScope = useSharedTaskScope(teamId)
  const [manager, setManager] = useState<string>()
  const identity = `${teamId}:${taskScope?.userId}:${taskScope?.epoch}`
  const change = useSyncExternalStore(
    subscribeCapyConnection,
    capyConnectionState,
    capyConnectionState,
  )
  const scope = taskScope && { ...taskScope, connectionVersion: change.version }
  const capability = useCapy<unknown>(scope, { kind: 'capabilities' }, active && !change.pending)
  const supported = capability.isSuccess && readCapabilities(capability.data).personalCapy === 3

  if (!scope || !active || change.pending || (capability.isSuccess && !supported)) return null
  if (capability.isError && !onClose) return null
  if (capability.isError)
    return (
      <div className="px-2 py-2">
        <QueryState query={capability} server />
        {onClose && (
          <Button size="sm" variant="ghost" onClick={onClose}>
            {t('Close')}
          </Button>
        )}
      </div>
    )

  return (
    <CapySidebar
      key={`${scope.teamId}:${scope.userId}:${scope.epoch}:${scope.connectionVersion}`}
      scope={scope}
      active={supported}
      tasks={tasks}
      onClose={onClose}
      manage={manager === identity}
      setManage={(open) => setManager(open ? identity : undefined)}
    />
  )
}

function CapySidebar({
  scope,
  active,
  tasks,
  onClose,
  manage,
  setManage,
}: Omit<Props, 'teamId'> & { scope: Scope; manage: boolean; setManage: (open: boolean) => void }) {
  const catalog = useCapy<Catalog>(scope, { kind: 'capy-captains' }, active)
  const data = catalog.isSuccess && catalog.data.connected ? catalog.data : null
  const denied = catalog.isError && parseAtlasError(catalog.error).code === 'agent_unauthorized'
  const showHeader = !tasks || denied
  const close = onClose ?? (() => setManage(false))
  const managing = manage || Boolean(onClose)

  if (!active || (!data && !showHeader)) return null

  return (
    <section data-ph-mask="" className="shrink-0 space-y-1 px-2 py-2">
      {!onClose && showHeader && (
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex min-w-0 items-center gap-2 text-[12px] font-medium text-secondary">
            <CapyMark />
            {t('Capy Captains')}
          </h3>
          <Button size="xs" variant="ghost" onClick={() => setManage(true)}>
            {t('Manage')}
          </Button>
        </div>
      )}
      {denied && !managing && (
        <p role="status" className="text-[12px] text-secondary">
          {t('No access')}
        </p>
      )}
      {data ? (
        <ConnectedCapy
          key={data.revision}
          scope={scope}
          tasks={tasks}
          dialogOnly={Boolean(onClose)}
          data={data}
          manage={managing}
          close={close}
        />
      ) : (
        managing && (
          <Modal open title={t('Capy Captains')} width={540} onClose={close}>
            <div className="space-y-3 px-5 pb-5 text-[13px]">
              {!catalog.isSuccess && <QueryState query={catalog} />}
              {!catalog.isPending && <CapyConnection scope={scope} connected={catalog.isError} />}
            </div>
          </Modal>
        )
      )}
    </section>
  )
}

function ConnectedCapy({
  scope,
  tasks,
  dialogOnly,
  data,
  manage,
  close,
}: {
  scope: Scope
  tasks?: boolean
  dialogOnly: boolean
  data: Extract<Catalog, { connected: true }>
  manage: boolean
  close: () => void
}) {
  const session = `${scope.teamId}:${scope.userId}:${scope.epoch}:${data.revision}`
  const ids = useSyncExternalStore(subscribeCapyConnection, () => selectedCaptains(session))
  const [opened, setOpened] = useState<string>()
  const pins = useCapy<Catalog>(
    scope,
    {
      kind: 'capy-captains',
      pinned: [...ids],
      revision: data.revision,
    },
    ids.length > 0,
  )
  const visible = pins.isSuccess && pins.data.connected ? pins.data.chosen : []
  const current = visible.find((item) => item.id === opened)

  if (tasks)
    return visible.length ? (
      <div data-capy-item="" className="space-y-1">
        <h3 className="flex items-center gap-2 text-[12px] font-medium text-secondary">
          <CapyMark />
          {t('Capy Captains')}
        </h3>
        {visible.map((captain) => (
          <CapyCrew key={captain.id} scope={scope} captain={captain} revision={data.revision} />
        ))}
      </div>
    ) : null

  return (
    <>
      {!dialogOnly &&
        visible.map((captain) => (
          <Button
            key={captain.id}
            data-capy-item=""
            size="sm"
            variant="ghost"
            className="w-full justify-start"
            onClick={() => setOpened(captain.id)}
          >
            <span dir="auto" className="truncate">
              {captain.name || 'Capy'}
            </span>
            <span className="ms-auto text-[11px] text-tertiary">{t('Personal')}</span>
          </Button>
        ))}
      {opened && (
        <Modal open title={t('Capy Captains')} width={640} onClose={() => setOpened(undefined)}>
          {current ? (
            <CapyHistory
              key={`${data.revision}:${current.id}:${current.projectId}`}
              scope={scope}
              captain={current}
              revision={data.revision}
            />
          ) : (
            <div className="space-y-3 px-5 pb-5 text-[13px] text-secondary">
              <p role="status">{t('No access')}</p>
            </div>
          )}
        </Modal>
      )}
      {manage && (
        <Modal open title={t('Capy Captains')} width={540} onClose={close}>
          <div data-ph-mask="" className="space-y-3 px-5 pb-5 text-[13px]">
            <CaptainPicker
              scope={scope}
              data={data}
              chosen={ids}
              pending={ids.length > 0 && pins.isPending}
              choose={(captain, selected) => selectCaptain(session, captain, selected)}
            />
            {pins.isError && <QueryState query={pins} />}
            <CapyConnection scope={scope} connected />
            <div className="flex justify-end">
              <Button size="sm" onClick={close}>
                {t('Done')}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
