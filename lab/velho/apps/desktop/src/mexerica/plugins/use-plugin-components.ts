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

type ComponentState = {
  status: 'unsupported' | 'checking' | 'error' | 'ready'
  items: ComponentStatus[]
}

let current: ComponentState = { status: 'checking', items: [] }
let started = false
let listening = false
const listeners = new Set<() => void>()

function publish(state: ComponentState) {
  current = state
  for (const listener of listeners) listener()
}

function update(items: ComponentStatus[]): void {
  // The initial IPC snapshot can arrive before the signed feeds finish checking.
  const checking = items.some((item) => item.busy)
  const failed = items.some((item) => item.problem || (item.installed && !item.latest))

  publish({ status: checking ? 'checking' : failed ? 'error' : 'ready', items })
}

async function readComponents() {
  if (typeof window.api?.mexericaComponents !== 'function') {
    publish({ status: 'unsupported', items: [] })

    return
  }

  const pending: ComponentState = { status: 'checking', items: current.items }

  publish(pending)
  try {
    if (!listening && typeof window.api.onMexericaComponents === 'function') {
      window.api.onMexericaComponents(update)
      listening = true
    }
    // Recheck the feeds after a component failure. A failed IPC read only needs a new read.
    const items =
      pending.items.length && typeof window.api.mexericaComponentsCheck === 'function'
        ? await window.api.mexericaComponentsCheck()
        : await window.api.mexericaComponents()

    // A push or action received during the read is newer than its snapshot.
    if (current === pending) update(items)
  } catch {
    if (current === pending) publish({ status: 'error', items: pending.items })
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  if (!started) {
    started = true
    void readComponents()
  }

  return () => listeners.delete(listener)
}

export function usePluginComponentState() {
  return useSyncExternalStore(subscribe, () => current)
}

export function retryPluginComponents() {
  if (current.status === 'error') void readComponents()
}

/** The components this computer can download, and how each stands, pushed on every change. */
export function usePluginComponents(): ComponentStatus[] {
  return usePluginComponentState().items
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
