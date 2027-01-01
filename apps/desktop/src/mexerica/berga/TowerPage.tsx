import { TowerControl } from 'lucide-react'

import { t } from '../../i18n'

import { BERGA_TOWER_PAGE } from './page'
import { TowerRoute } from './TowerRoute'

import type { OpenAdjustmentDraft } from './useStepAdjustment'
import type { ReactNode } from 'react'

/** What the page needs of the team's page context (ScopeRenderContext). */
export type PageContext = {
  scope: { teamId: string }
  currentUserId: string
  onOpenConversation: (sessionId: string) => void
  onOpenConversationWithDraft?: OpenAdjustmentDraft
  onSelectActive: (key: string) => void
  renderPage: (pageKey: string, title: string, icon: ReactNode, content: ReactNode) => ReactNode
}

/**
 * The Control tower's old address (links, the rail's old button, shortcuts) opens BERGA's chat
 * with the tower beside it. Where BERGA's chat cannot open, the tower shows as a page as before.
 */
export function renderBergaTower(ctx: PageContext) {
  return ctx.renderPage(
    BERGA_TOWER_PAGE,
    t('Control tower'),
    <TowerControl className="size-3.5 text-tertiary" strokeWidth={1.8} />,
    <TowerRoute key={`${ctx.scope.teamId}:${ctx.currentUserId}`} ctx={ctx} />,
  )
}
