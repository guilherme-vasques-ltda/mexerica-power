// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { MemoryMethods } from '../methods/MemoryMethods'
import { SharedProjects } from '../project-memory/SharedProjects'
import { SavedAnswers } from '../saved-answers/SavedAnswers'

import { Notebooks } from './Notebooks'
import { MemoryPreferences } from './Preferences'
import { Reviews } from './Reviews'

import type { AgentMemoryScope } from '../../api'
import type { Owner } from './queries'
import type { MemorySettingsTab } from './settings-route'
import type { ReactNode } from 'react'

export type MemoryTab = Exclude<MemorySettingsTab, `${string}-instructions`>
type Props = {
  tab: MemoryTab
  owner: Owner
  filter: string
  onCount?: (count: number) => void
  children: (scope: AgentMemoryScope) => ReactNode
}

export function MemoryCenter({ tab, owner, filter, onCount, children }: Props) {
  if (tab === 'personal' || tab === 'team') return <>{children(tab)}</>

  return (
    <div key={tab} className="min-h-0 flex-1 overflow-auto scrollbar-thin">
      <div className="mx-auto max-w-[820px] space-y-4 px-6 py-5 text-[13px] text-main">
        {tab === 'reviews' && <Reviews owner={owner} filter={filter} onCount={onCount} />}
        {tab === 'preferences' && <MemoryPreferences owner={owner} />}
        {tab === 'notebooks' && <Notebooks owner={owner} filter={filter} onCount={onCount} />}
        {tab === 'projects' && <SharedProjects teamId={owner.teamId} />}
        {tab === 'methods' && <MemoryMethods teamId={owner.teamId} />}
        {tab === 'saved-answers' && <SavedAnswers teamId={owner.teamId} />}
      </div>
    </div>
  )
}
