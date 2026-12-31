import { useEffect, useSyncExternalStore } from 'react'

import { selectScope } from '../../../app/workspace/store/workspaceState'
import { toast } from '../../../components/ui/toast'
import { t } from '../../../i18n'
import { confirmConversationAccess } from '../../notification-target/access'

import { LiveCallBar } from './LiveCallBar'
import { placeCall } from './place-call'
import { returnToCall } from './return-to-call'
import { callable, onScopeChange, revealConversation } from './scopes'
import { liveCalls, useLiveCallState } from './store'

import type { WorkspaceStore } from '../../../app/workspace/store/workspaceStore'

/** Keep the original destination and the microphone controls visible during navigation. */
export function LiveCallAway({
  pane,
  focusSession,
}: {
  pane: () => WorkspaceStore | undefined
  focusSession: (sessionId: string, teamId?: string) => boolean
}) {
  const state = useLiveCallState()
  const sessionId = state?.sessionId
  const visible = useSyncExternalStore(
    onScopeChange,
    () => sessionId !== undefined && callable.has(sessionId),
    () => false,
  )

  useEffect(() => () => liveCalls.end(), [])

  if (!sessionId || visible) return null

  const goBack = () =>
    void returnToCall({
      call: liveCalls.current,
      currentTeamId: () => {
        const shown = pane()?.getState()

        return shown && selectScope(shown)?.teamId
      },
      confirmAccess: confirmConversationAccess,
      open: (id, teamId) => {
        if (!focusSession(id, teamId)) pane()?.actions.selectSession(id, { teamId })
        revealConversation(id)
      },
      refused: () => toast.info(t('You can no longer open this conversation.')),
    })

  return (
    <div className="pointer-events-none absolute inset-x-3 top-3 z-40 flex justify-center">
      <div className="pointer-events-auto w-full max-w-md">
        <LiveCallBar sessionId={sessionId} place={placeCall} onOpen={goBack} />
      </div>
    </div>
  )
}
