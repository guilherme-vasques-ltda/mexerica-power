// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../shared/i18n'
import { isWebUrl } from '../shared/protocol'

import type { ManagedTabInfo } from '../shared/protocol'

type TabOptions = {
  tabs: ManagedTabInfo[]
  open: boolean
  error: string
  pending: ReadonlySet<number>
  onToggle: (open: boolean) => void
  onFocus: (tabId: number) => void
  onControl: (tab: ManagedTabInfo) => void
  onCloseAll: () => void
}

function row(tab: ManagedTabInfo, options: TabOptions): HTMLLIElement {
  const item = document.createElement('li')
  const link = document.createElement('button')
  const title = document.createElement('span')
  const detail = document.createElement('span')
  const control = document.createElement('button')
  const pending = options.pending.has(tab.tabId)
  const label = tab.control === 'person' ? t('returnBrowserTab') : t('takeBrowserTab')
  const host = isWebUrl(tab.url) ? new URL(tab.url).host : ''

  item.className = 'bg-tab-row'
  item.setAttribute('aria-busy', String(pending))
  link.type = 'button'
  link.className = 'bg-tab-page'
  link.dataset.tabFocus = String(tab.tabId)
  title.className = 'bg-tab-title'
  title.dir = 'auto'
  title.textContent = tab.title || host || t('browserTab')
  detail.className = 'bg-tab-detail'
  const state =
    tab.control === 'person'
      ? t('youControlTab')
      : pending
        ? t('waitingForTabControl')
        : tab.control === 'taking'
          ? t('tabControlNotConfirmed')
          : tab.control === 'elsewhere'
            ? t('tabHeldElsewhere')
            : tab.agentName || (tab.canCloseWithGroup ? t('tabAgentUnknown') : '')

  // In a narrow panel the end is cut, and who has control must not be what goes.
  const parts = tab.control || pending ? [state, host] : [host, state]

  detail.textContent = parts.filter(Boolean).join(' · ')
  link.append(title, detail)
  link.addEventListener('click', () => options.onFocus(tab.tabId))
  control.type = 'button'
  control.className = 'bg-tab-control'
  control.dataset.tabControl = String(tab.tabId)
  control.disabled = pending
  control.textContent = label
  control.setAttribute('aria-label', `${label} · ${title.textContent}`)
  control.addEventListener('click', () => options.onControl(tab))
  item.append(link, control)

  return item
}

export function renderBrowserTabs(bar: HTMLElement, options: TabOptions): void {
  const focused = document.activeElement as HTMLElement | null
  const focusedControl = bar.contains(focused) ? focused?.dataset.tabControl : undefined
  const focusedPage = bar.contains(focused) ? focused?.dataset.tabFocus : undefined
  const focusSummary = bar.contains(focused) && focused?.tagName === 'SUMMARY'

  bar.hidden = options.tabs.length === 0 && !options.error
  if (bar.hidden) {
    bar.replaceChildren()

    return
  }

  const details = document.createElement('details')
  const summary = document.createElement('summary')
  const list = document.createElement('ul')

  details.open = options.open
  details.className = 'bg-tabs-list'
  summary.textContent = t('browserTabsCount', { n: options.tabs.length })
  details.addEventListener('toggle', () => {
    if (details.isConnected) options.onToggle(details.open)
  })
  list.className = 'bg-tabs-rows'
  list.append(...options.tabs.map((tab) => row(tab, options)))
  details.append(summary, list)

  if (options.tabs.some((tab) => tab.canCloseWithGroup && !tab.control)) {
    const close = document.createElement('button')

    close.type = 'button'
    close.className = 'bg-tab-close'
    close.textContent = t('closeBgTabs')
    close.addEventListener('click', options.onCloseAll)
    details.append(close)
  }
  if (options.error) {
    const notice = document.createElement('p')

    notice.className = 'bg-tab-error'
    notice.setAttribute('role', 'alert')
    notice.textContent = options.error
    details.append(notice)
  }
  bar.replaceChildren(details)

  if (focusedControl) {
    const next = details.querySelector<HTMLButtonElement>(`[data-tab-control="${focusedControl}"]`)

    if (next?.disabled) summary.focus()
    else (next ?? summary).focus()
  } else if (focusedPage) {
    details.querySelector<HTMLButtonElement>(`[data-tab-focus="${focusedPage}"]`)?.focus()
  } else if (focusSummary) {
    summary.focus()
  }
}
