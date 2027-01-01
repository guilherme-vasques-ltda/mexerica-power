// The panel of a project as two tabs, its Tasks and its issues. A server without the issues
// keeps the panel as it was.
import { Tabs } from '@base-ui/react/tabs'
import { Activity, useRef } from 'react'

import { t } from '../../../i18n'
import { useCapability } from '../../projects/queries'
import { useSeen } from '../useSeen'

import { IssuePanel } from './IssuePanel'
import { usePanelTab } from './panelTab'
import { TabList } from './TabList'

import type { PanelTab } from './panelTab'
import type { IssuePanelProps } from './IssuePanel'
import type { ReactNode } from 'react'

export function PanelTabs({
  covered,
  bar,
  children,
  ...issues
}: IssuePanelProps & {
  /** Another screen lies over the panel. */
  covered: boolean
  /** The panel's header around its title, which is the tabs when there are two. */
  bar: (title: ReactNode) => ReactNode
  /** The Tasks. */
  children: ReactNode
}) {
  const on = useCapability(issues.teamId, 'issues')
  const [tab, setTab] = usePanelTab(issues.projectId)
  const root = useRef<HTMLDivElement>(null)
  const seen = useSeen(root)

  if (!on)
    return (
      <>
        {bar(<h2>{t('Tasks')}</h2>)}
        {children}
      </>
    )

  return (
    <Tabs.Root
      ref={root}
      value={tab}
      onValueChange={(next) => setTab(next as PanelTab)}
      className="flex min-h-0 flex-1 flex-col"
    >
      {bar(
        <div className="min-w-0 flex-1">
          <TabList />
        </div>,
      )}
      <Tabs.Panel value="tasks" className="flex min-h-0 flex-1 flex-col">
        {children}
      </Tabs.Panel>
      <Tabs.Panel value="issues" keepMounted className="flex min-h-0 flex-1 flex-col">
        {/* Put away, it keeps its place and asks the server nothing. */}
        <Activity mode={tab === 'issues' && !covered && seen ? 'visible' : 'hidden'}>
          <IssuePanel {...issues} />
        </Activity>
      </Tabs.Panel>
    </Tabs.Root>
  )
}
