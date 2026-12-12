import { TowerControl } from 'lucide-react'

import { t } from '../../i18n'

import { LazyTower } from './LazyTower'
import { BERGA_TOWER_PAGE } from './page'

import type { ReactNode } from 'react'

/** What the page needs of the team's page context (ScopeRenderContext). */
type PageContext = {
  scope: { teamId: string }
  currentUserId: string
  onOpenConversation: (sessionId: string) => void
  onSelectActive: (key: string) => void
  renderPage: (pageKey: string, title: string, icon: ReactNode, content: ReactNode) => ReactNode
}

/** The Control tower inside the team's page frame, loaded on first open. */
export function renderBergaTower(ctx: PageContext) {
  return ctx.renderPage(
    BERGA_TOWER_PAGE,
    t('Control tower'),
    <TowerControl className="size-3.5 text-tertiary" strokeWidth={1.8} />,
    <LazyTower
      teamId={ctx.scope.teamId}
      userId={ctx.currentUserId}
      onOpenConversation={ctx.onOpenConversation}
      onOpenInbox={() => ctx.onSelectActive('team.inbox')}
    />,
  )
}
