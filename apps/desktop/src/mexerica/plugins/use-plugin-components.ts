// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useSyncExternalStore } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import type {
  ComponentAction,
  ComponentId,
  ComponentProblem,
  ComponentStatus,
} from '../../../shared/mexerica/plugin-components'

let current: ComponentStatus[] = []
let started = false
const listeners = new Set<() => void>()

function update(next: ComponentStatus[]): void {
  current = next
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  if (!started) {
    started = true
    try {
      void window.api.mexericaComponents().then(update, () => {})
      window.api.onMexericaComponents(update)
    } catch {
      // A window without the bridge (the web app) has no components to install.
    }
  }
  listeners.add(listener)

  return () => listeners.delete(listener)
}

/** The components this computer can download, and how each stands, pushed on every change. */
export function usePluginComponents(): ComponentStatus[] {
  return useSyncExternalStore(subscribe, () => current)
}

/** Whether a component is installed on this computer; false where there is no bridge (the web app). */
export const useComponentInstalled = (id: ComponentId) =>
  usePluginComponents().some((status) => status.id === id && Boolean(status.installed))

export const problemText: Record<ComponentProblem, (program?: string) => string> = {
  download: () => t('Could not download it. Check the connection and try again.'),
  unsigned: () => t('The download is not signed by Mexerica, so nothing was installed.'),
  checksum: () => t('A downloaded file did not match, so nothing was installed.'),
  older: () => t('The download site offered an older version, so nothing changed.'),
  unsupported: () => t('This program does not run on this computer, so nothing changed.'),
  foreign: (program = '') =>
    t('Another file is already at {path}. It was left as it is. Move it and install again.', {
      path: program,
    }),
  other: () => t('Something went wrong. Nothing was changed.'),
}

/** Runs one action and says in a toast when it did not work; the state arrives pushed. */
export async function runComponentAction(id: ComponentId, action: ComponentAction) {
  const next = await window.api.mexericaComponentAction(id, action)
  const changed = next.find((status) => status.id === id)

  update(next)
  if (changed?.problem)
    toast.error(t('The plugin was not changed'), problemText[changed.problem](changed.program))
}

export const setPluginComponents = update
