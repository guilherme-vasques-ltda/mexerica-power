import { webOrigin } from '../../electron/mexerica/cua-browser-policy.ts'
import { isRecord } from '../../shared/mexerica/chrome-wire-values.ts'
import { readChromePagePermission } from '../../shared/mexerica/skyberga-chrome-permission.ts'
import { chrome } from '../chrome-api.ts'
import { pageBrowserKey } from './page-key-store.ts'
import { pairChromePage } from './page-link.ts'
import { permissionsFor } from './page-popup.ts'
import { createChromePageWorker } from './page-worker.ts'

import type {
  ChromePagePermission,
  ChromePageScope,
} from '../../shared/mexerica/skyberga-chrome-permission.ts'

const PREF = 'skybergaPagePermission'
const INSTALL = 'skybergaPageInstallation'
const OFF: ChromePagePermission = { available: false, enabled: false, scope: 'selected', sites: [] }

export function installChromePageRuntime(ready: Promise<void>) {
  let link: Awaited<ReturnType<typeof pairChromePage>> = null
  let pulse: AbortController | undefined
  let connecting: AbortController | undefined
  let preference = OFF
  let storage = Promise.resolve()
  let revision = 0

  async function allowed(origin: string, required: ChromePageScope) {
    const mine = revision
    const origins = permissionsFor('selected', origin)
    const current = () =>
      !!link &&
      mine === revision &&
      preference.enabled &&
      (required === 'all' || preference.sites.includes(origin)) &&
      (preference.scope === 'all' || preference.sites.includes(origin))

    return (
      origins.length > 0 &&
      current() &&
      (await chrome.permissions.contains({ origins })) &&
      current()
    )
  }

  const worker = createChromePageWorker(allowed)

  async function disconnect() {
    revision++
    void worker.release()
    pulse?.abort()
    connecting?.abort()
    const was = link

    link = null
    pulse = undefined
    connecting = undefined
    await was?.disconnect().catch(() => {})
  }

  async function poll(connected: NonNullable<typeof link>, signal: AbortSignal) {
    try {
      for (;;) {
        if (signal.aborted || link !== connected) break
        await worker.take(connected, signal)
      }
    } finally {
      if (link === connected) await disconnect()
    }
  }

  async function connect(code: string) {
    if (link || connecting) return false
    const abort = new AbortController()

    connecting = abort
    try {
      const keys = await pageBrowserKey(true)
      const stored = await chrome.storage.local.get([INSTALL, PREF])
      const installation =
        typeof stored[INSTALL] === 'string' ? stored[INSTALL] : crypto.randomUUID()

      if (!keys || abort.signal.aborted) return false
      await chrome.storage.local.set({ [INSTALL]: installation })
      const paired = await pairChromePage(code, installation, keys, abort.signal)

      if (!paired || abort.signal.aborted || connecting !== abort) return false
      preference = readChromePagePermission(stored[PREF]) ?? OFF
      link = paired
      pulse = new AbortController()
      void poll(paired, pulse.signal).catch(() => {})

      return true
    } finally {
      if (connecting === abort) connecting = undefined
    }
  }

  async function openSite() {
    const window = await chrome.windows.getLastFocused({ windowTypes: ['normal'] })

    if (window.incognito || window.id === undefined) return
    const tabs = await chrome.tabs.query({ windowId: window.id, active: true })
    const id = tabs[0]?.id

    if (id === undefined || tabs.length !== 1 || tabs[0]?.incognito) return
    const frames = await chrome.webNavigation.getAllFrames({ tabId: id })
    const top = frames?.find((frame) => frame.frameId === 0)

    return top && webOrigin(top.url)?.origin
  }

  async function permission(change: unknown) {
    const site = await openSite().catch(() => undefined)
    const state = () => ({
      ...preference,
      available: !!link || preference.available,
      connected: Boolean(link),
      openSite: site,
    })

    if (!link || !isRecord(change)) return state()
    let next: ChromePagePermission | null = null

    if (change.addOpenSite === true && site) {
      const covered = await chrome.permissions.contains({
        origins: permissionsFor('selected', site),
      })

      if (covered)
        next = {
          available: true,
          enabled: true,
          scope: 'selected',
          sites: [...new Set([...preference.sites, site])],
        }
    } else if (
      typeof change.enabled === 'boolean' &&
      (change.scope === 'all' || change.scope === 'selected')
    ) {
      const origins = permissionsFor(change.scope)
      const valid =
        !change.enabled ||
        (change.scope === 'selected'
          ? preference.sites.length > 0
          : await chrome.permissions.contains({ origins }))

      if (valid)
        next = { ...preference, available: true, enabled: change.enabled, scope: change.scope }
    }
    if (!next) return state()
    const mine = ++revision
    const saving = next

    void worker.release()
    preference = { ...saving, enabled: false }
    const saved = storage.then(() => chrome.storage.local.set({ [PREF]: saving }))

    storage = saved.catch(() => {})
    try {
      await saved
      if (mine === revision) {
        preference = saving
        if (!saving.enabled) await disconnect()
      }
    } catch {
      if (!saving.enabled) await disconnect()
    }

    return state()
  }

  chrome.permissions.onRemoved.addListener(() => {
    revision++
    void worker.release()
  })
  chrome.runtime.onMessage.addListener((raw, sender, reply) => {
    if (
      sender.id !== chrome.runtime.id ||
      sender.url !== chrome.runtime.getURL('popup.html') ||
      !isRecord(raw)
    )
      return
    if (raw.type === 'page-pair' && typeof raw.invite === 'string') {
      void ready
        .then(() => connect(raw.invite as string))
        .then(
          (ok) => reply({ ok }),
          () => reply({ ok: false }),
        )

      return true
    }
    if (raw.type === 'page-permission') {
      void ready.then(() => permission(raw.change)).then(reply, () => reply(OFF))

      return true
    }
  })
}
