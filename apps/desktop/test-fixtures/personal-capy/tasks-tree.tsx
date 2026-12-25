// The Tasks list as the sidebar builds it, over two fictitious jobs.
import { FolderGit2 } from 'lucide-react'
import { useState } from 'react'

import { SidebarSectionList } from '../../src/components/sidebar/sections-list'
import { taskPageSections } from '../../src/components/sidebar/task-page-sections'
import { useCapyProjectRows } from '../../src/mexerica/bot-bridge/useCapyProjectRows'
import { useServerProjects } from '../../src/mexerica/projects/queries'
import { withServerProjects } from '../../src/mexerica/projects/sidebar'

import type { Item } from '../../src/components/sidebar/types'

const job = (key: string, label: string, mexericaProjectId: string): Item => ({
  key,
  label,
  mexericaProjectId,
  enabled: true,
  task: true,
  icon: FolderGit2,
})
const jobs = [
  job('agent-session:one', 'Conferir o estoque', '11111111-1111-4111-8111-111111111111'),
  job('agent-session:two', 'Atualizar o guia', '22222222-2222-4222-8222-222222222222'),
]

export function TasksTree({ teamId }: { teamId: string }) {
  const [folded, setFolded] = useState<string[]>([])
  const toggle = ({ title }: { title?: string }) =>
    setFolded((all) =>
      all.includes(title!) ? all.filter((key) => key !== title) : [...all, title!],
    )
  const projects = useServerProjects(teamId)
  const capy = useCapyProjectRows(teamId, toggle)
  const items = capy(
    withServerProjects(jobs, projects, (key) => ({ onActivate: () => toggle({ title: key }) })),
  )
  const nothing = () => {}

  return (
    <div className="px-2">
      <SidebarSectionList
        sections={taskPageSections(items).map((section) => ({ ...section, title: undefined }))}
        scope={{ kind: 'team', teamId }}
        active=""
        teamView
        newChatActive={false}
        archivingIds={new Set<string>()}
        isGroupCollapsed={({ title }) => folded.includes(title!)}
        toggleGroup={toggle}
        favoriteMatch={() => undefined}
        canFavorite={() => false}
        toggleFavorite={nothing}
        onItemMenu={nothing}
        onSelect={nothing}
      />
    </div>
  )
}
