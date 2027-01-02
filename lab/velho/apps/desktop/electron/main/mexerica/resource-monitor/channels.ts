import { BrowserWindow, dialog } from 'electron'

import { RESOURCE_MONITOR_BATCH } from '../../../../shared/mexerica/resource-monitor.ts'
import { agentAccount, callJson } from '../../../agent/http.ts'
import { onPageGone } from '../../../page-owner.ts'
import { activeLocaleCode, t } from '../../i18n.ts'
import { owner } from '../../local-ipc-owner.ts'
import { embeddedEngine } from '../../local-runtime/index.ts'

import { monitorCapability } from './capability.ts'
import { resourceMonitor } from './registry.ts'

import type { ResourceActionResult } from '../../../../shared/mexerica/resource-monitor.ts'
import type { IpcMainInvokeEvent } from 'electron'

const offered = new WeakSet<AbortSignal>()
const id = /^[a-f0-9]{24}$/iu
const handle = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u

async function accountOffer() {
  const account = await agentAccount().catch(() => null)

  if (!account || !embeddedEngine) return null
  const value = await callJson('GET', '/agent/bots/capabilities', undefined, 5_000, account).catch(
    () => null,
  )

  if (account.signal.aborted || !monitorCapability(value)) {
    offered.delete(account.signal)

    return null
  }
  offered.add(account.signal)

  return account
}

async function confirmEnd(window: BrowserWindow, signal: AbortSignal, count: number) {
  const current = () => !signal.aborted

  if (window.isDestroyed() || !window.isFocused() || !current()) return false
  const selected = t('{count} selected', {
    count: new Intl.NumberFormat(activeLocaleCode()).format(count),
  })

  // eslint-disable-next-line no-restricted-properties -- Ending local processes requires a native confirmation.
  const result = await dialog.showMessageBox(window, {
    type: 'warning',
    message: t('End the selected tasks?'),
    detail: `${selected}\n\n${t('Unfinished work may be lost. Your conversations stay saved.')}`,
    buttons: [t('Cancel'), t('End tasks')],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
    signal,
  })

  return result.response === 1 && current()
}

export const resourceMonitorChannels = {
  'resource-monitor:available': async (event: IpcMainInvokeEvent) => {
    owner(event)

    return Boolean(await accountOffer())
  },
  'resource-monitor:list': async (event: IpcMainInvokeEvent, team: unknown) => {
    owner(event)
    if (typeof team !== 'string' || !id.test(team)) return null
    const account = await agentAccount().catch(() => null)

    return account && offered.has(account.signal)
      ? resourceMonitor.list({ account: account.signal, team })
      : null
  },
  'resource-monitor:act': async (
    event: IpcMainInvokeEvent,
    team: unknown,
    action: unknown,
    ids: unknown,
  ): Promise<ResourceActionResult> => {
    const contents = owner(event)
    const window = BrowserWindow.fromWebContents(contents)

    if (
      !window?.isFocused() ||
      typeof team !== 'string' ||
      !id.test(team) ||
      (action !== 'stop' && action !== 'end') ||
      !Array.isArray(ids) ||
      ids.length === 0 ||
      ids.length > RESOURCE_MONITOR_BATCH ||
      !Array.from(ids).every((value: unknown) => typeof value === 'string' && handle.test(value))
    )
      return 'unavailable'
    const page = new AbortController()
    const detach = onPageGone(contents, () => page.abort())

    try {
      const account = await accountOffer()

      if (!account || page.signal.aborted || window.isDestroyed() || !window.isFocused())
        return 'unavailable'
      const signal = AbortSignal.any([page.signal, account.signal])

      return await resourceMonitor.act({ account: account.signal, team }, action, ids, () =>
        confirmEnd(window, signal, ids.length),
      )
    } finally {
      detach()
    }
  },
}
