import { useEffect } from 'react'

import { t } from '../../i18n'

import { ItemDetail, RequestDetail } from './TowerDetail'
import { SpecialistDetail, TowerSettingsPanel } from './TowerOverview'

import type { TowerPage } from './contract'
import type { useTower } from './useTower'

export type SidePanel =
  | { kind: 'item'; id: string }
  | { kind: 'request'; id: string }
  | { kind: 'bot'; botId: string }
  | { kind: 'settings' }
  | null

type TowerState = ReturnType<typeof useTower>

export function TowerDrawer({
  panel,
  page,
  state,
  teamId,
  userId,
  refresh,
  onOpenSession,
  onAskBerga,
  onClose,
}: {
  panel: Exclude<SidePanel, null>
  page: TowerPage
  state: TowerState
  teamId: string
  userId: string
  refresh: () => Promise<unknown>
  onOpenSession: (sessionId: string) => void
  onAskBerga: () => void
  onClose: () => void
}) {
  const item =
    panel.kind === 'item' ? state.rows.find((row) => row.sessionId === panel.id) : undefined
  const request =
    panel.kind === 'request' ? page.requests.find((entry) => entry.id === panel.id) : undefined
  const bot =
    panel.kind === 'bot' ? page.bots.find((entry) => entry.botId === panel.botId) : undefined
  const settingsOpen = panel.kind === 'settings'

  const missing = !item && !request && !bot && !settingsOpen

  useEffect(() => {
    if (missing) onClose()
  }, [missing, onClose])

  if (missing) return null
  const common = {
    botName: (botId: string) => state.names.get(botId),
    onClose,
    onOpenSession,
    onAskBerga,
  }

  return (
    <aside
      aria-label={settingsOpen ? t('Rules and notices') : t('Details')}
      className="min-h-0 flex-1 overflow-y-auto border-t border-line-control/60 bg-surface-sheet p-4 @[56rem]:w-[380px] @[56rem]:flex-none @[56rem]:shrink-0 @[56rem]:border-l @[56rem]:border-t-0 @[56rem]:p-5"
    >
      {item && <ItemDetail row={item} onOpenInbox={() => state.answerInInbox(item)} {...common} />}
      {request && <RequestDetail request={request} teamId={teamId} refresh={refresh} {...common} />}
      {bot && (
        <SpecialistDetail
          bot={bot}
          teamId={teamId}
          userId={userId}
          onShowWork={(botId) => {
            state.change({ botId, tab: 'all' })
            onClose()
          }}
          onClose={onClose}
        />
      )}
      {settingsOpen && (
        <TowerSettingsPanel
          teamId={teamId}
          userId={userId}
          autonomy={page.autonomy}
          onOpenSession={onOpenSession}
          onClose={onClose}
        />
      )}
    </aside>
  )
}
