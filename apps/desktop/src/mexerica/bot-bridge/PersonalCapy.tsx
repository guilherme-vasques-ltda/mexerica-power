import clsx from 'clsx'
import { useState, useSyncExternalStore } from 'react'

import { parseAtlasError } from '../../api/errors'
import { Modal } from '../../components/Modal'
import { SIDEBAR_GROUP_TITLE_CLASS } from '../../components/SidebarNavItem'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { capyReason } from './personal-capy-failure'
import { useCapyRefused } from './personal-capy-health'
import { captainNeedsYou, rowMark } from './personal-capy-needs-you'
import { useCapy } from './personal-capy-queries'
import {
  openCaptain,
  openedCaptain,
  selectCaptain,
  subscribeCapyConnection,
} from './personal-capy-session'
import { capyErrorText } from './personal-capy-text'
import { CapyConnection } from './PersonalCapyConnection'
import { CapyCrew } from './PersonalCapyCrew'
import { CapyHeading } from './PersonalCapyHeading'
import { NeedsYouMark } from './PersonalCapyNeedsYou'
import { CaptainPicker } from './PersonalCapyPicker'
import { CapyProjectLinks } from './PersonalCapyProjects'
import { CapyAvatar, QueryState } from './PersonalCapyStates'
import { useCapyTree } from './useCapyTree'
import { useChosenCaptains, usePersonalCapyScope } from './usePersonalCapy'

import type { Catalog, Scope } from './personal-capy-queries'
import type { CapyFold } from './PersonalCapyHeading'
import type { ReactNode } from 'react'

type Props = {
  teamId: string
  active?: boolean
  tasks?: boolean
  onClose?: () => void
  /** Whether the main page is showing a Captain's conversation. */
  current?: boolean
  /** Shows the main page of the Captain just chosen. */
  onOpen?: () => void
  /** Folds the section on the Bots page. */
  fold?: CapyFold
}

export function PersonalCapy({
  teamId,
  active = true,
  tasks,
  onClose,
  current,
  onOpen,
  fold,
}: Props) {
  const { scope, capability, supported, changing } = usePersonalCapyScope(teamId, active)
  const [manager, setManager] = useState<string>()
  const identity = `${teamId}:${scope?.userId}:${scope?.epoch}`

  if (!scope || !active || changing || (capability.isSuccess && !supported)) return null
  if (capability.isError && !onClose) return null
  if (capability.isError)
    return (
      <div className="px-2 py-2">
        <QueryState query={capability} scope={scope} op={{ kind: 'capabilities' }} server />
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
      current={current}
      onOpen={onOpen}
      fold={fold}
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
  current,
  onOpen,
  fold,
  manage,
  setManage,
}: Omit<Props, 'teamId'> & { scope: Scope; manage: boolean; setManage: (open: boolean) => void }) {
  const catalog = useCapy<Catalog>(scope, { kind: 'capy-captains' }, active)
  const refused = useCapyRefused(scope)
  const data = catalog.isSuccess && catalog.data.connected ? catalog.data : null
  // A key this server cannot open has its own code, with the refused key's reason.
  const denied =
    catalog.isError &&
    (parseAtlasError(catalog.error).code === 'agent_unauthorized' ||
      capyReason(catalog.error) === 'key_refused')
  const showHeader = !tasks || denied
  const close = onClose ?? (() => setManage(false))
  const managing = manage || Boolean(onClose)

  if (!active || (!data && !showHeader)) return null

  const heading = (count?: number) =>
    !onClose &&
    showHeader && <CapyHeading fold={fold} count={count} onManage={() => setManage(true)} />

  return (
    <section data-ph-mask="" className={clsx('shrink-0 space-y-1', tasks ? 'px-2 py-2' : 'py-1')}>
      {!data && heading()}
      {denied && !managing && (
        <p role="status" className="text-[12px] text-secondary">
          {capyErrorText(catalog.error)}
        </p>
      )}
      {data ? (
        <ConnectedCapy
          key={data.revision}
          scope={scope}
          tasks={tasks}
          dialogOnly={Boolean(onClose)}
          current={current}
          onOpen={onOpen}
          heading={heading}
          folded={fold?.collapsed}
          data={data}
          manage={managing}
          close={close}
        />
      ) : (
        managing && (
          <Modal open title={t('Capy Captains')} width={540} onClose={close}>
            <div className="space-y-3 px-5 pb-5 text-[13px]">
              {!catalog.isSuccess && (
                <QueryState query={catalog} scope={scope} op={{ kind: 'capy-captains' }} />
              )}
              {(!catalog.isPending || refused) && (
                <CapyConnection scope={scope} connected={catalog.isError || refused} />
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
  tasks,
  dialogOnly,
  current,
  onOpen,
  heading,
  folded,
  data,
  manage,
  close,
}: {
  scope: Scope
  tasks?: boolean
  dialogOnly: boolean
  current?: boolean
  onOpen?: () => void
  heading: (count?: number) => ReactNode
  folded?: boolean
  data: Extract<Catalog, { connected: true }>
  manage: boolean
  close: () => void
}) {
  const { session, ids, pins, health, visible } = useChosenCaptains(scope, data.revision)
  const opened = useSyncExternalStore(subscribeCapyConnection, () => openedCaptain(session))
  const tree = useCapyTree(scope.teamId)

  if (tasks) {
    // A Captain shown inside a team project is not repeated here.
    const placed = new Set(tree.captains.map((captain) => captain.id))
    const loose = tree.pending ? [] : visible.filter((captain) => !placed.has(captain.id))

    return loose.length ? (
      <div data-capy-item="" className="space-y-1">
        <h3 className={SIDEBAR_GROUP_TITLE_CLASS}>{t('Capy Captains')}</h3>
        {loose.map((captain) => (
          <CapyCrew
            key={captain.id}
            scope={scope}
            captain={captain}
            revision={data.revision}
            health={health}
          />
        ))}
      </div>
    ) : null
  }

  return (
    <>
      {heading(visible.length)}
      {!dialogOnly && !folded && (
        <ul className="space-y-0.5">
          {visible.map((captain) => {
            const selected = Boolean(current) && captain.id === opened
            const mark = rowMark(captainNeedsYou(captain), health)
            const name = captain.name || 'Capy'

            return (
              <li key={captain.id} data-capy-item="" data-sidebar-row="">
                <button
                  type="button"
                  aria-current={selected ? 'page' : undefined}
                  title={mark?.stale ? `${name} · ${mark.hint}` : name}
                  className={clsx(
                    'flex h-9 w-full items-center gap-2 rounded-lg px-1.5 text-start text-[13px] text-main',
                    selected
                      ? 'bg-[var(--sidebar-overlay-active)] font-medium'
                      : 'hover:bg-[var(--sidebar-overlay-hover)]',
                  )}
                  onClick={() => {
                    openCaptain(session, captain.id)
                    onOpen?.()
                  }}
                >
                  <CapyAvatar face={captain.face} />
                  <span dir="auto" className="min-w-0 flex-1 truncate">
                    {captain.name || 'Capy'}
                  </span>
                  {mark && <NeedsYouMark {...mark} />}
                </button>
              </li>
            )
          })}
        </ul>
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
            {pins.isError && (
              <QueryState
                query={pins}
                scope={scope}
                op={{ kind: 'capy-captains', pinned: [...ids], revision: data.revision }}
              />
            )}
            <CapyProjectLinks scope={scope} />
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
