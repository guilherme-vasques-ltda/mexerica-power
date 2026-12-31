// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Made-up tab titles. Opening or dragging never sends, approves or publishes.
import { useState } from 'react'

import { WorkspaceTabs } from '../../src/app/workspace/tabs/WorkspaceTabs'
import { createWorkspaceTab } from '../../src/app/workspaceTabFactory'

import type { TabDropPlacement } from '../../src/app/workspace/tabs/tabsTypes'
import type { WorkspaceTabState } from '../../src/app/workspaceTabState'

const titles = ['Laranja', 'Folha', 'Gomo']

function named(title: string): WorkspaceTabState {
  return { ...createWorkspaceTab('equipe-exemplo'), active: 'team.chat', restoredTitle: title }
}

function move(
  tabs: WorkspaceTabState[],
  id: string,
  targetId: string,
  placement: TabDropPlacement,
) {
  const tab = tabs.find((item) => item.id === id)
  const next = tabs.filter((item) => item.id !== id)
  const index = next.findIndex((item) => item.id === targetId)

  if (!tab || index < 0) return tabs
  next.splice(placement === 'after' ? index + 1 : index, 0, tab)

  return next
}

export function Strip() {
  const [tabs, setTabs] = useState(() => titles.map(named))
  const [active, setActive] = useState(tabs[0]?.id ?? null)
  const [saves, setSaves] = useState(0)
  const order = tabs.map((tab) => tab.restoredTitle).join('|')

  return (
    <div className="bg-main text-main" data-order={order} data-saves={saves}>
      <WorkspaceTabs
        userId="preview"
        tabs={tabs}
        activeTabId={active}
        accounts={undefined}
        databaseConnectionsByTeam={{}}
        onSelect={setActive}
        onNew={() => {}}
        onClose={() => {}}
        onDuplicate={() => {}}
        onCloseOthers={() => {}}
        onReorder={(id, targetId, placement) => {
          setSaves((count) => count + 1)
          setTabs((current) => move(current, id, targetId, placement))
        }}
        onCopyPageUrl={() => {}}
        pageWindowUrl={() => null}
        conversationId={null}
      />
    </div>
  )
}
