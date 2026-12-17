// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { recordDiag } from './diagnostics'

type DetachListener = (tabId: number, reason: string) => void

const attached = new Set<number>()
const listeners = new Set<DetachListener>()
let installed = false

export function installDebuggerListeners(): void {
  if (installed || !chrome.debugger?.onDetach) return
  installed = true
  chrome.debugger.onDetach.addListener((source, reason) => {
    if (source.tabId === undefined) return
    attached.delete(source.tabId)
    recordDiag('warn', `Debugger detached from tab ${source.tabId}: ${reason}`)
    for (const fn of listeners) fn(source.tabId, reason)
  })
}

export function onDebuggerDetach(fn: DetachListener): () => void {
  listeners.add(fn)

  return () => listeners.delete(fn)
}

export function attachedTabIds(): number[] {
  return [...attached]
}

export function isAttached(tabId: number): boolean {
  return attached.has(tabId)
}

export async function attachDebugger(tabId: number): Promise<void> {
  installDebuggerListeners()
  if (attached.has(tabId)) return
  try {
    await chrome.debugger.attach({ tabId }, '1.3')
    attached.add(tabId)
    recordDiag('info', `Debugger attached to tab ${tabId}`)
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)

    if (/already attached/i.test(msg)) {
      attached.add(tabId)

      return
    }
    throw error
  }
}

export async function detachDebugger(tabId: number): Promise<void> {
  if (!attached.has(tabId)) return
  attached.delete(tabId)
  await chrome.debugger.detach({ tabId }).catch(() => {})
  recordDiag('info', `Debugger detached from tab ${tabId}`)
}

export async function detachAllDebuggers(): Promise<void> {
  const ids = [...attached]

  attached.clear()
  await Promise.all(ids.map((id) => chrome.debugger.detach({ tabId: id }).catch(() => {})))
  if (ids.length > 0) recordDiag('info', `Detached debuggers from ${ids.length} tab(s)`)
}
