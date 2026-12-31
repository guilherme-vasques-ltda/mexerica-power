import { MessagesSquare } from 'lucide-react'
import { useSyncExternalStore } from 'react'

import { EmptyState } from '../../components/EmptyState'
import { t } from '../../i18n'

import { useCapy } from './personal-capy-queries'
import { openedCaptain, subscribeCapyConnection } from './personal-capy-session'
import { CapyConnection } from './PersonalCapyConnection'
import { CapyHistory } from './PersonalCapyDetails'
import { ConversationSkeleton, QueryState } from './PersonalCapyStates'
import { useChosenCaptains, usePersonalCapyScope } from './usePersonalCapy'

import type { Catalog, Scope } from './personal-capy-queries'
import type { ReactNode } from 'react'

function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center p-6 text-center text-[13px] text-secondary">
      {children}
    </div>
  )
}

const choose = () => (
  <EmptyState
    icon={MessagesSquare}
    title={t('Capy Captains')}
    description={t('Choose a Captain in the sidebar.')}
  />
)
const noAccess = () => (
  <Notice>
    <div className="space-y-2">
      <p role="status">{t('No access')}</p>
      <p>{t('Choose a Captain in the sidebar.')}</p>
    </div>
  </Notice>
)
const keyForm = (scope: Scope) => <CapyConnection scope={scope} connected={false} />

/** The conversation with the Captain chosen in the sidebar, as a Bot's chat fills the main area. */
export function CapyCaptainPage({ teamId }: { teamId: string }) {
  const { scope, capability, supported, changing } = usePersonalCapyScope(teamId, true)

  if (!scope || changing || capability.isPending) return <ConversationSkeleton />
  if (capability.isError)
    return (
      <Notice>
        <QueryState query={capability} scope={scope} op={{ kind: 'capabilities' }} server />
      </Notice>
    )
  if (!supported) return noAccess()

  return (
    <Connected
      key={`${scope.teamId}:${scope.userId}:${scope.epoch}:${scope.connectionVersion}`}
      scope={scope}
    />
  )
}

function Connected({ scope }: { scope: Scope }) {
  const catalog = useCapy<Catalog>(scope, { kind: 'capy-captains' })

  if (catalog.isPending) return <ConversationSkeleton />
  if (!catalog.isSuccess)
    return (
      <Notice>
        <QueryState
          query={catalog}
          scope={scope}
          op={{ kind: 'capy-captains' }}
          keyForm={keyForm(scope)}
        />
      </Notice>
    )
  if (!catalog.data.connected) return choose()

  return <Chosen key={catalog.data.revision} scope={scope} revision={catalog.data.revision} />
}

function Chosen({ scope, revision }: { scope: Scope; revision: string }) {
  const { session, ids, pins, visible } = useChosenCaptains(scope, revision)
  const opened = useSyncExternalStore(subscribeCapyConnection, () => openedCaptain(session))
  const current = visible.find((item) => item.id === opened)

  if (!ids.includes(opened)) return choose()
  if (current)
    return (
      <CapyHistory
        key={`${revision}:${current.id}:${current.projectId}`}
        scope={scope}
        captain={current}
        revision={revision}
      />
    )
  if (pins.isSuccess) return noAccess()
  if (pins.isPending) return <ConversationSkeleton />

  return (
    <Notice>
      <QueryState
        query={pins}
        scope={scope}
        op={{ kind: 'capy-captains', pinned: [...ids], revision }}
        keyForm={keyForm(scope)}
      />
    </Notice>
  )
}
