import { ChevronDown, Copy, Undo2, X } from 'lucide-react'
import { useState } from 'react'

import { workspaceTabDisplayMeta } from '../../app/tabDisplayMeta'
import { restorePersistedTab } from '../../app/workspacePersistence'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '../../components/ui/menu'
import { t } from '../../i18n'

import type { WorkspaceController } from '../../app/workspace/useWorkspaceController'

export function TabMenu({ ws }: { ws: WorkspaceController }) {
  const {
    tabs,
    activeTabId,
    accounts,
    databaseConnectionsByTeam,
    workspaceActions,
    closedTabSnapshotsRef,
  } = ws
  const [canReopen, setCanReopen] = useState(false)

  return (
    <Menu
      onOpenChange={(open) => {
        if (open) setCanReopen(closedTabSnapshotsRef.current.length > 0)
      }}
    >
      <MenuTrigger
        aria-label={t('Open tabs') + ' (' + String(tabs.length) + ')'}
        title={t('See the open tabs')}
        className="titlebar-no-drag flex h-7 shrink-0 items-center gap-1 rounded-lg px-1.5 text-xs font-semibold tabular-nums text-secondary hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus"
      >
        {tabs.length}
        <ChevronDown size={12} aria-hidden />
      </MenuTrigger>
      <MenuContent align="end" className="w-64">
        {tabs.map((tab) => {
          const meta = workspaceTabDisplayMeta(
            tab,
            accounts,
            databaseConnectionsByTeam[tab.scope.teamId] ?? [],
          )

          return (
            <MenuItem
              key={tab.id}
              icon={meta.icon}
              title={meta.title}
              selected={activeTabId === tab.id}
              onClick={() => workspaceActions.activateTab(tab.id)}
            >
              <span className="block truncate text-start">{meta.title}</span>
            </MenuItem>
          )
        })}
        <MenuSeparator />
        {activeTabId && (
          <>
            <MenuItem icon={<Copy size={14} />} onClick={() => ws.duplicateTab(activeTabId)}>
              {t('Duplicate tab')}
            </MenuItem>
            <MenuItem
              icon={<X size={14} />}
              disabled={tabs.length < 2}
              onClick={() => ws.closeOtherTabs(activeTabId)}
            >
              {t('Close others')}
            </MenuItem>
          </>
        )}
        <MenuItem
          icon={<Undo2 size={14} />}
          disabled={!canReopen}
          onClick={() => {
            const snapshot = closedTabSnapshotsRef.current.pop()
            const tab = snapshot && restorePersistedTab(snapshot)

            if (tab) workspaceActions.openTab(tab)
          }}
        >
          {t('Reopen closed tab')}
        </MenuItem>
      </MenuContent>
    </Menu>
  )
}
