// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { useState } from 'react'

import { NewChatButton } from '../../components/sidebar/NewChatButton'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { BergaStart } from '../../mexerica/berga/BergaStart'
import { BERGA_NAME } from '../../mexerica/berga/name'
import { useBergaEnabled } from '../../mexerica/berga/queries'
import { ContinueSessions } from '../../mexerica/continue-sessions/ContinueSessions'

import { CornerSidebarToggle } from './CornerSidebarToggle'

export function WorkspaceBotsStart({
  teamId,
  onOpen,
  visible = true,
  loaded = true,
  firstBot = false,
}: {
  visible?: boolean
  /** Whether the team's Bots are listed yet: until then the intro can't say if it is the first. */
  loaded?: boolean
  firstBot?: boolean
  teamId: string
  onOpen: (sessionId: string) => void
}) {
  const enabled = useBergaEnabled(teamId)
  const user = useCurrentUser()
  const [creating, setCreating] = useState(false)
  const start = enabled && user && firstBot && loaded && !creating

  return (
    <main
      data-workspace-focus-surface="session"
      inert={!visible}
      aria-hidden={!visible}
      className={clsx(
        'workspace-content-surface min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
        visible ? 'flex' : 'hidden',
      )}
    >
      <div className="workspace-agent-titlebar sheet-titlebar-row titlebar-drag flex shrink-0 items-center gap-2 pl-3 text-[13px] font-medium text-secondary">
        <CornerSidebarToggle />
        {start ? BERGA_NAME : t('New Bot')}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto [container-type:size]">
        <div className="flex min-h-full flex-col px-6 pb-8">
          <div className="mx-auto my-auto flex w-full max-w-[820px] flex-col py-10">
            {start ? (
              <BergaStart
                teamId={teamId}
                userId={user.id}
                select={onOpen}
                create={() => setCreating(true)}
              />
            ) : (
              <NewChatButton
                firstBot={firstBot}
                visible={visible && loaded}
                teamId={teamId}
                onCreated={onOpen}
                empty
              />
            )}
            <ContinueSessions teamId={teamId} shown={visible} onOpen={onOpen} />
          </div>
        </div>
      </div>
    </main>
  )
}
