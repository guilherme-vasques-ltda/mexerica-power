// In place of the transcript, the undo page when it is open; under it, the link to every change
// of the conversation (MEP-1305).
import { TURN_UNDO_ENABLED } from '../../../../shared/mexerica/turn-undo'

import { ChangesLink } from './ChangesLink'
import { useUndoPage } from './undoPage'
import { UndoPreviewPage } from './UndoPreviewPage'

import type { Tab } from '../../../components/agent/panel/model'
import type { ReactNode } from 'react'

export function UndoGate({
  tab,
  list,
  teamId,
}: {
  teamId?: string | null
  tab: Tab
  list: ReactNode
}) {
  const page = useUndoPage(tab.sessionId)

  if (!TURN_UNDO_ENABLED) return <>{list}</>
  if (
    page &&
    (!page.remote ||
      (page.remote.runtimeId === tab.runtimeId &&
        page.remote.teamId === teamId &&
        !tab.readOnly &&
        !tab.foreign))
  )
    return (
      <UndoPreviewPage
        key={JSON.stringify([page.sessionId, page.remote, page.checkpointIds])}
        page={page}
        title={tab.title}
      />
    )

  return (
    <>
      {list}
      <ChangesLink tab={tab} teamId={teamId} />
    </>
  )
}
