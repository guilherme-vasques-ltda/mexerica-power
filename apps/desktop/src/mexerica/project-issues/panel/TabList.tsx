// The two sides of a project, its Tasks and its issues, wherever they are drawn.
import { Tabs } from '@base-ui/react/tabs'

import { t } from '../../../i18n'

const TAB =
  'min-h-7 cursor-pointer rounded-lg px-3 text-[13px] font-semibold text-secondary outline-none hover:text-main focus-visible:ring-1 focus-visible:ring-line-focus data-[active]:bg-surface-raised data-[active]:text-main data-[active]:shadow-sm'

export function TabList() {
  return (
    <Tabs.List className="inline-flex gap-0.5 rounded-xl bg-appBg p-0.5">
      <Tabs.Tab value="tasks" className={TAB}>
        {t('Tasks')}
      </Tabs.Tab>
      <Tabs.Tab value="issues" className={TAB}>
        {t('Issues')}
      </Tabs.Tab>
    </Tabs.List>
  )
}
