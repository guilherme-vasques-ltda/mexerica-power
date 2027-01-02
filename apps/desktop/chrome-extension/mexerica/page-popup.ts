import { chromePageCopy } from '../../shared/mexerica/skyberga-chrome-copy.ts'
import { readChromePagePermission } from '../../shared/mexerica/skyberga-chrome-permission.ts'
import { chrome } from '../chrome-api.ts'

import { popupCopy } from './page-popup-copy.ts'

import type {
  ChromePagePermission,
  ChromePagePermissionChange,
  ChromePageScope,
} from '../../shared/mexerica/skyberga-chrome-permission.ts'

type Exchange = (change?: ChromePagePermissionChange) => Promise<unknown>

function readState(raw: unknown) {
  const permission = readChromePagePermission(raw)

  if (!permission) return null
  const connected = !!raw && typeof raw === 'object' && 'connected' in raw && raw.connected === true

  return { ...permission, connected }
}

export async function mountChromePagePopup(
  container: HTMLElement,
  language: string,
  exchange: Exchange = (change) => chrome.runtime.sendMessage({ type: 'page-permission', change }),
): Promise<void> {
  const doc = container.ownerDocument
  const text = chromePageCopy(language)
  const [linked, unlinked, , disconnect] = popupCopy[text.lang]
  const status = doc.getElementById('skyberga-page-status')
  const state = await exchange().then(readState, () => null)

  if (!state?.available) return
  container.dir = text.dir
  container.lang = text.lang
  container.hidden = false
  const face = doc.querySelector<HTMLImageElement>('.chrome-popup-face')

  if (face) face.hidden = false
  let busy = false

  function render(shown: ChromePagePermission & { connected: boolean }, error = false) {
    const label = doc.createElement('label')
    const toggle = doc.createElement('input')
    const tip = doc.createElement('p')
    const choices = doc.createElement('fieldset')
    const legend = doc.createElement('legend')
    const list = doc.createElement('details')
    const summary = doc.createElement('summary')
    const origins = doc.createElement('ul')
    const add = doc.createElement('button')
    const sites = doc.createElement('div')
    const protectedText = doc.createElement('p')
    const footer = doc.createElement('p')
    const actions = doc.createElement('div')
    const unlink = doc.createElement('button')
    const problem = doc.createElement('p')

    if (status) {
      status.dir = text.dir
      status.lang = text.lang
      status.textContent = shown.connected ? linked : unlinked
      status.hidden = false
    }
    label.className = 'sky-chrome-switch'
    toggle.type = 'checkbox'
    toggle.role = 'switch'
    toggle.checked = shown.connected && shown.enabled
    toggle.disabled = !shown.connected
    toggle.setAttribute('aria-describedby', 'sky-chrome-tip')
    label.append(toggle, text.allow)
    tip.id = 'sky-chrome-tip'
    tip.textContent = text.help
    legend.textContent = text.scope
    choices.append(legend)
    for (const scope of ['selected', 'all'] as const) {
      const row = doc.createElement('label')
      const option = doc.createElement('input')

      row.className = 'sky-chrome-scope'
      option.type = 'radio'
      option.name = 'sky-chrome-scope'
      option.checked = scope === shown.scope
      option.addEventListener('change', (event) => {
        if (event.isTrusted && option.checked)
          void change({ enabled: true, scope }, `scope-${scope}`)
      })
      option.id = `scope-${scope}`
      row.append(option, text[scope])
      choices.append(row)
    }
    choices.hidden = !toggle.checked
    summary.textContent = text.sites
    for (const site of shown.sites) {
      const item = doc.createElement('li')

      item.textContent = site
      origins.append(item)
    }
    list.append(summary, origins)
    add.textContent = text.add
    add.type = 'button'
    add.id = 'sky-chrome-add'
    add.disabled = !shown.openSite || shown.sites.includes(shown.openSite)
    add.addEventListener('click', (event) => {
      if (event.isTrusted) void change({ addOpenSite: true }, add.id)
    })
    sites.className = 'sky-chrome-sites'
    sites.hidden = !toggle.checked || shown.scope !== 'selected'
    sites.append(list, add)
    protectedText.className = 'sky-chrome-private'
    protectedText.textContent = `${text.ends} ${text.private}`
    footer.className = 'sky-chrome-settings'
    footer.textContent = text.settings
    actions.className = 'sky-chrome-footer'
    unlink.textContent = disconnect
    unlink.type = 'button'
    unlink.hidden = !shown.connected
    unlink.addEventListener('click', (event) => {
      if (event.isTrusted)
        void change({ enabled: false, scope: shown.scope }, 'skyberga-page-status')
    })
    actions.append(footer, unlink)
    problem.role = 'alert'
    problem.hidden = !error
    problem.textContent = text.failed
    toggle.id = 'sky-chrome-enabled'
    toggle.addEventListener('change', (event) => {
      if (!event.isTrusted) return
      if (toggle.checked && shown.scope === 'selected' && !shown.sites.length) {
        toggle.checked = false
        choices.hidden = false
        sites.hidden = false
        add.focus()
      } else void change({ enabled: toggle.checked, scope: shown.scope }, toggle.id)
    })

    async function change(next: ChromePagePermissionChange, focus: string) {
      if (busy) return
      busy = true
      toggle.disabled = true
      add.disabled = true
      choices.disabled = true
      unlink.disabled = true

      const origins =
        'addOpenSite' in next
          ? permissionsFor('selected', shown.openSite)
          : next.enabled && next.scope === 'all'
            ? permissionsFor('all')
            : []
      const saved = await (async () => {
        if (origins.length && !(await chrome.permissions.request({ origins }))) return shown
        if ('addOpenSite' in next && !origins.length) return null

        return readState(await exchange(next))
      })().catch(() => null)

      busy = false
      if (!saved?.available) {
        const fetched = await exchange().then(readState, () => null)

        if (fetched?.available) render(fetched, true)
        else {
          if (status) status.textContent = ''
          problem.hidden = false
          container.replaceChildren(problem)
        }
      } else render(saved)
      doc.getElementById(focus)?.focus()
    }

    container.replaceChildren(label, tip, choices, sites, protectedText, actions, problem)
  }

  render(state)
}

export function permissionsFor(scope: ChromePageScope, site?: string): string[] {
  if (scope === 'all') return ['https://*/*', 'http://*/*']
  if (!site || !URL.canParse(site)) return []
  const url = new URL(site)

  return ['http:', 'https:'].includes(url.protocol) && url.origin === site
    ? [`${url.protocol}//${url.hostname}/*`]
    : []
}
