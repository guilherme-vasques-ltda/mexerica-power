// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { recordDiag } from './diagnostics'

type DetachListener = (tabId: number, reason: string) => void

const attached = new Set<number>()
const listeners = new Set<DetachListener>()
let installed = false
let mayAttach: (tabId: number) => Promise<boolean> = async () => true

/** Sets the check every tab passes right before the debugger attaches and right after. */
export function setAttachCheck(check: (tabId: number) => Promise<boolean>): void {
  mayAttach = check
}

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
  if (!(await mayAttach(tabId))) throw new Error('This tab is not available.')
  if (attached.has(tabId)) return
  try {
    await chrome.debugger.attach({ tabId }, '1.3')
    attached.add(tabId)
    recordDiag('info', `Debugger attached to tab ${tabId}`)
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)

    if (!/already attached/i.test(msg)) throw error
    attached.add(tabId)
  }
  if (await mayAttach(tabId)) return
  await detachDebugger(tabId)
  throw new Error('This tab is not available.')
}

export async function detachDebugger(tabId: number, confirm = false): Promise<void> {
  if (!attached.has(tabId) && !confirm) return
  try {
    await chrome.debugger.detach({ tabId })
  } catch (error) {
    // The developer tools of the person also count as attached, and they stay.
    const free = /not attached|no tab with/i.test(error instanceof Error ? error.message : '')

    if (
      confirm &&
      !free &&
      (await chrome.debugger.getTargets()).some((tab) => tab.tabId === tabId && tab.attached)
    ) {
      throw error
    }
  }
  attached.delete(tabId)
  recordDiag('info', `Debugger detached from tab ${tabId}`)
}

export async function detachAllDebuggers(): Promise<void> {
  const ids = [...attached]

  attached.clear()
  await Promise.all(ids.map((id) => chrome.debugger.detach({ tabId: id }).catch(() => {})))
  if (ids.length > 0) recordDiag('info', `Detached debuggers from ${ids.length} tab(s)`)
}
