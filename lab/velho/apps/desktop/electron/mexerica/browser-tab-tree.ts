export type TrackedTabLike<TContents extends object> = {
  dockTab?: string
  opener?: TContents
  window: {
    isDestroyed(): boolean
    isVisible(): boolean
  }
}

/**
 * True while a dock tab is on screen, a popup window is visible, or a popup's opener chain is on screen.
 */
export function isTrackedTabOnScreen<
  TContents extends object,
  TTab extends TrackedTabLike<TContents>,
>(
  tabs: ReadonlyMap<TContents, TTab>,
  onScreen: ReadonlySet<string>,
  tab: TTab,
  seen = new Set<TTab>(),
): boolean {
  if (seen.has(tab)) return false
  seen.add(tab)
  if (tab.dockTab) return onScreen.has(tab.dockTab)
  if (!tab.window.isDestroyed() && tab.window.isVisible()) return true
  const opener = tab.opener && tabs.get(tab.opener)

  return Boolean(opener && isTrackedTabOnScreen(tabs, onScreen, opener, seen))
}

/** True while a dock tab or a popup's opener chain is awaited by human handoff. */
export function isTrackedTabAwaited<
  TContents extends object,
  TTab extends TrackedTabLike<TContents>,
>(
  tabs: ReadonlyMap<TContents, TTab>,
  awaited: ReadonlyMap<string, unknown>,
  tab: TTab,
  seen = new Set<TTab>(),
): boolean {
  if (seen.has(tab)) return false
  seen.add(tab)
  if (tab.dockTab) return awaited.has(tab.dockTab)
  const opener = tab.opener && tabs.get(tab.opener)

  return Boolean(opener && isTrackedTabAwaited(tabs, awaited, opener, seen))
}

/** Returns every tracked ancestor opener of `contents`, nearest first. */
export function ancestorsOf<TContents extends object, TTab extends TrackedTabLike<TContents>>(
  tabs: ReadonlyMap<TContents, TTab>,
  contents: TContents,
): TContents[] {
  const result: TContents[] = []
  const visited = new Set<TContents>([contents])
  let current = tabs.get(contents)?.opener

  while (current && !visited.has(current)) {
    visited.add(current)
    if (tabs.has(current)) result.push(current)
    current = tabs.get(current)?.opener
  }

  return result
}

/** Returns every tracked descendant popup opened directly or transitively by `root`. */
export function descendantsOf<TContents extends object, TTab extends TrackedTabLike<TContents>>(
  tabs: ReadonlyMap<TContents, TTab>,
  root: TContents,
): [TContents, TTab][] {
  const result: [TContents, TTab][] = []
  const visited = new Set<TContents>([root])
  const queue: TContents[] = [root]

  while (queue.length > 0) {
    const parent = queue.shift()

    if (!parent) continue
    for (const [candidate, tab] of tabs) {
      if (tab.opener !== parent || visited.has(candidate)) continue
      visited.add(candidate)
      result.push([candidate, tab])
      queue.push(candidate)
    }
  }

  return result
}
