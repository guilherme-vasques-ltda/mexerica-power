import { useEffect, useRef, useState } from 'react'

import { LazyTower } from './LazyTower'
import { fullTowerAsked, fullTowerShown } from './navigation'
import { setTowerColumn } from './screen/column'
import { bergaScreenOn } from './screen/preference'
import { useOpenBergaChat } from './shell'
import { setTowerPanel } from './tower-panel'

import type { PageContext } from './TowerPage'

/** Opens BERGA's chat with the tower beside it, or shows the tower as a page where it cannot. */
export function TowerRoute({ ctx }: { ctx: PageContext }) {
  const teamId = ctx.scope.teamId
  const [page, setPage] = useState(fullTowerAsked)
  const { open } = useOpenBergaChat(teamId, ctx.currentUserId, (sessionId) => {
    if (bergaScreenOn(teamId, ctx.currentUserId)) setTowerColumn({ open: true })
    else setTowerPanel({ open: true })
    ctx.onOpenConversation(sessionId)
  })
  const asked = useRef(false)

  useEffect(() => {
    if (asked.current) return
    asked.current = true
    if (page) return fullTowerShown()
    void open().then((outcome) => {
      if (outcome !== 'opened' && outcome !== 'stale') setPage(true)
    })
  }, [open, page])

  if (!page) return <div className="h-full min-w-0 flex-1" />

  return (
    <LazyTower
      teamId={teamId}
      userId={ctx.currentUserId}
      onOpenConversation={ctx.onOpenConversation}
      onOpenAdjustment={ctx.onOpenConversationWithDraft}
      onOpenInbox={() => ctx.onSelectActive('team.inbox')}
    />
  )
}
