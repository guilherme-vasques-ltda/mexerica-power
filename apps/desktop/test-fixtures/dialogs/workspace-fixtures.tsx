// Isolated copy fixtures for the dialogs preview, with made-up folders and branches.
import { useState } from 'react'

import { ConversationSet } from '../../src/mexerica/project-workspaces/ConversationSet'
import { WorktreeSelector } from '../../src/mexerica/project-workspaces/WorktreeSelector'

import { members, setId } from './workspace-data'

import type { WorkspaceSelection } from '../../src/mexerica/project-workspaces/contract'

export function Creation() {
  const [selection, setSelection] = useState<WorkspaceSelection>({
    mode: 'worktree',
    branchSlug: 'cardapio-de-verao',
    repos: ['site', 'api', 'app'],
  })

  return (
    <div className="w-[560px] rounded-lg bg-surface-panel p-4">
      <WorktreeSelector
        teamId="demo"
        folder="/projetos/padaria"
        selection={selection}
        onSelect={setSelection}
        onCommands={() => {}}
      />
    </div>
  )
}

export function SetPills({ managing }: { managing: boolean }) {
  return (
    <div className="flex w-[640px] flex-wrap items-center gap-1 rounded-lg bg-surface-panel p-2">
      <ConversationSet
        setId={setId}
        members={members}
        teamId="demo"
        visible
        managing={managing}
        onManage={() => {}}
      />
    </div>
  )
}
