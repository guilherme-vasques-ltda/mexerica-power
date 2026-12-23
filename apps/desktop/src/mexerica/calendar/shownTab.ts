import type { AutomationTab, AvailableTabs } from './AutomationTabs'

/** The chosen tab, or the calendar once the server stops announcing the chosen one. */
export function shownTab(tab: AutomationTab, { loopsOn, checksOn }: AvailableTabs): AutomationTab {
  if (tab === 'loops' && loopsOn) return 'loops'

  return tab === 'checks' && checksOn ? 'checks' : 'calendar'
}
