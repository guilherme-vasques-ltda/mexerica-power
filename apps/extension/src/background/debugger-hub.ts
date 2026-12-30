// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { recordDiag } from './diagnostics'

type DetachListener = (tabId: number, reason: string) => void

const attached = new Map<number, symbol>()
const attaching = new Map<number, Promise<void>>()
const detaching = new Map<number, Promise<void>>()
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
  return [...attached.keys()]
}

export function isAttached(tabId: number): boolean {
  return attached.has(tabId)
}

export function debuggerAttachment(tabId: number): symbol | undefined {
  return attached.get(tabId)
}

export type AttachmentCheck = { signal: AbortSignal; mayUse: () => Promise<boolean> }

export async function attachDebugger(tabId: number, check?: AttachmentCheck): Promise<void> {
  installDebuggerListeners()
  for (;;) {
    check?.signal.throwIfAborted()
    const pending = attaching.get(tabId) ?? detaching.get(tabId)

    if (!pending) break
    await pending.catch(() => {})
  }
  const operation = attach(tabId, check).finally(() => attaching.delete(tabId))

  attaching.set(tabId, operation)

  return operation
}

async function attach(tabId: number, check?: AttachmentCheck) {
  const allowed = async () =>
    !check?.signal.aborted &&
    (await mayAttach(tabId)) &&
    (!check || (!check.signal.aborted && (await check.mayUse())))

  if (!(await allowed())) throw new Error('This tab is not available.')
  check?.signal.throwIfAborted()
  if (attached.has(tabId)) return
  try {
    await chrome.debugger.attach({ tabId }, '1.3')
  } catch (error) {
    if (
      !(error instanceof Error) ||
      error.message !== `Another debugger is already attached to the tab with id: ${tabId}.`
    )
      throw error
  }
  attached.set(tabId, Symbol())
  recordDiag('info', `Debugger attached to tab ${tabId}`)
  if ((await allowed().catch(() => false)) && !check?.signal.aborted) return
  await detachDebugger(tabId, true)
  throw new Error('This tab is not available.')
}

export function detachDebugger(tabId: number, confirm = false): Promise<void> {
  const pending = detaching.get(tabId)

  if (pending) return pending
  const operation = detach(tabId, confirm).finally(() => detaching.delete(tabId))

  detaching.set(tabId, operation)

  return operation
}

async function detach(tabId: number, confirm: boolean) {
  const attachment = attached.get(tabId)

  if (!attachment && !confirm) return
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
  if (attached.get(tabId) === attachment) attached.delete(tabId)
  recordDiag('info', `Debugger detached from tab ${tabId}`)
}

export async function detachAllDebuggers(): Promise<void> {
  const ids = attachedTabIds()

  await Promise.all(ids.map((id) => detachDebugger(id).catch(() => {})))
  if (ids.length > 0) recordDiag('info', `Detached debuggers from ${ids.length} tab(s)`)
}
