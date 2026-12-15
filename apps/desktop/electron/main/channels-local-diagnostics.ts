import { BrowserWindow, dialog } from 'electron'

import { parseAction } from '../local-diagnostics/process-actions.ts'
import { localDiagnostics } from '../local-diagnostics/service.ts'

import { t } from './i18n.ts'
import { diagnosticPage } from './local-diagnostics-page.ts'
import { owner } from './local-ipc-owner.ts'

import type { TerminationDetails } from '../local-diagnostics/process-actions.ts'
import type { IpcMainInvokeEvent } from 'electron'

async function confirmTermination(
  window: BrowserWindow,
  signal: AbortSignal,
  target: TerminationDetails,
) {
  if (window.isDestroyed() || signal.aborted) return false
  const name = target.name ?? t('Unknown process')
  const process = t('{name} (PID {pid})', { name, pid: target.pid })
  const endpoint =
    target.port === undefined
      ? process
      : t('{process} is listening on port {port}.', { process, port: target.port })
  const scope = target.wholeExecution
    ? t('This ends the entire command and its child processes.')
    : t('This ends only the selected process.')
  // eslint-disable-next-line no-restricted-properties -- Process termination requires an OS-native confirmation.
  const result = await dialog.showMessageBox(window, {
    type: 'warning',
    title: t('Stop process'),
    message: t('Stop this local process?'),
    detail: [endpoint, scope].join('\n\n'),
    buttons: [t('Cancel'), t('Stop process')],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
    signal,
  })

  return result.response === 1
}

export const localDiagnosticsChannels = {
  'local-diagnostics:get-state': (event: IpcMainInvokeEvent) =>
    localDiagnostics.state(diagnosticPage(owner(event))),
  'local-diagnostics:list-ports': (event: IpcMainInvokeEvent, fresh: unknown) =>
    localDiagnostics.listPorts(diagnosticPage(owner(event)), fresh === true),
  'local-diagnostics:subscribe': (event: IpcMainInvokeEvent) => {
    const contents = owner(event)
    const page = diagnosticPage(contents)

    page.stop ??= localDiagnostics.subscribe(page, (payload) => {
      if (!contents.isDestroyed()) contents.send('local-diagnostics:event', payload)
    })
  },
  'local-diagnostics:unsubscribe': (event: IpcMainInvokeEvent) => {
    const page = diagnosticPage(owner(event))

    page.stop?.()
    page.stop = undefined
  },
  'local-diagnostics:action': (event: IpcMainInvokeEvent, value: unknown) => {
    const contents = owner(event)
    const page = diagnosticPage(contents)
    const request = parseAction(value)
    const window = BrowserWindow.fromWebContents(contents)

    if (!request || !window) return { ok: false, reason: 'failed' } as const

    return localDiagnostics.action(page, request, page.controller.signal, (target) =>
      confirmTermination(window, page.controller.signal, target),
    )
  },
}
