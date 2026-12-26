import { frecency, searchDockHistory } from '../../lib/dockHistory'
import { launcherMatchRank, rankNewTabOptions, withAddressOption } from '../../lib/launcherMatch'

import type { DockHistoryEntry } from '../../lib/dockHistory'
import type { NewTabOption } from '../../lib/launcherMatch'

export type OptionGroup = {
  key: string
  title: string
  favorites?: boolean
  defaultCollapsed?: boolean
  options: NewTabOption[]
}

export function advancedTool({ key }: { key: string }) {
  return ['team.terminal', 'team.terminal.runtime', 'team.monitoring'].includes(key)
}

export function searchDestinations(
  groups: OptionGroup[],
  history: DockHistoryEntry[],
  historyOption: (entry: DockHistoryEntry) => NewTabOption,
  address: NewTabOption | null,
  query: string,
  now: number,
) {
  const destinations = new Map<string, NewTabOption>()
  const scores = new Map<string, number>()

  for (const entry of history) {
    const label = entry.title.toLocaleLowerCase()

    scores.set(label, Math.max(scores.get(label) ?? 0, frecency(entry, now)))
  }
  for (const group of groups) {
    if (group.key === 'recent') continue
    for (const option of group.options) {
      if (destinations.has(option.id)) continue
      destinations.set(option.id, {
        ...option,
        detail: group.title,
        frecency: scores.get(option.label.toLocaleLowerCase()),
      })
    }
  }
  const hrefs = new Set<string>()

  for (const option of destinations.values()) {
    if (option.item?.href && launcherMatchRank(option.label, query) !== null)
      hrefs.add(option.item.href)
  }
  const matches = searchDockHistory(history, query, now)
    .filter((entry) => !hrefs.has(entry.href))
    .map(historyOption)

  return withAddressOption(
    rankNewTabOptions([...destinations.values(), ...matches], query),
    address,
    query,
  )
}
