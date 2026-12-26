import type { WorkspaceTabsProps } from '../../app/workspace/tabs/tabsTypes'
import type { KeyboardEvent } from 'react'

export function tabKeyDown(
  event: KeyboardEvent<HTMLDivElement>,
  {
    tabs,
    onSelect,
    onClose,
    onReorder,
  }: Pick<WorkspaceTabsProps, 'tabs' | 'onSelect' | 'onClose' | 'onReorder'>,
  refs: Map<string, HTMLDivElement>,
) {
  const { key, shiftKey, target } = event

  if (event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return
  const view = event.currentTarget.ownerDocument.defaultView

  if (!view || !(target instanceof view.HTMLElement) || !target.hasAttribute('data-page-path'))
    return
  const index = tabs.findIndex((tab) => refs.get(tab.id)?.contains(target))

  if (index < 0) return
  const id = tabs[index].id
  const focus = (tabId: string) =>
    refs.get(tabId)?.querySelector<HTMLButtonElement>('[data-page-path]')?.focus()

  if (key === 'Delete' && !shiftKey) {
    event.preventDefault()
    if (event.repeat) return
    const neighbor = tabs[index + 1] ?? tabs[index - 1]

    if (neighbor) focus(neighbor.id)
    onClose(id)

    return
  }
  const arrow = key === 'ArrowRight' || key === 'ArrowLeft'

  if (!arrow && (shiftKey || (key !== 'Home' && key !== 'End'))) return
  event.preventDefault()
  const step =
    (key === 'ArrowRight') !== (view.getComputedStyle(target).direction === 'rtl') ? 1 : -1

  if (shiftKey) {
    const neighbor = tabs[index + step]

    if (neighbor) onReorder(id, neighbor.id, step > 0 ? 'after' : 'before')

    return
  }
  const next =
    key === 'Home'
      ? 0
      : key === 'End'
        ? tabs.length - 1
        : (index + step + tabs.length) % tabs.length

  focus(tabs[next].id)
  onSelect(tabs[next].id)
}
