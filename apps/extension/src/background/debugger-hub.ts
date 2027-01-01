// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { recordDiag } from './diagnostics'
import {
  canReleaseDebugger,
  debuggerTabsToRelease,
  forgetDebuggerLinks,
  rememberDebuggerLink,
} from './tab-manager'

type DetachListener = (tabId: number, reason: string) => void
type Detachment = { attachment: symbol | undefined; operation: Promise<void> }
type Scope = { sessionKey: string; isCurrent: () => boolean }
type ActiveScope = Scope & { releaseEpoch: number }

const attached = new Map<number, symbol>()
const attaching = new Map<number, Promise<void>>()
const detaching = new Map<number, Detachment>()
const releasing = new Map<number, Promise<void>>()
const scopes = new Map<number, ActiveScope>()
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
    markReleaseStarted(source.tabId)
    void forgetStoppedTab(source.tabId)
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

export async function withDebuggerScope<T>(
  tabId: number,
  scope: Scope,
  work: () => Promise<T>,
): Promise<T> {
  const running = { ...scope, releaseEpoch: 0 }

  scopes.set(tabId, running)
  try {
    return await work()
  } finally {
    if (scopes.get(tabId) === running) scopes.delete(tabId)
  }
}

export async function attachDebugger(tabId: number, check?: AttachmentCheck): Promise<void> {
  installDebuggerListeners()
  const scope = scopes.get(tabId)

  for (;;) {
    check?.signal.throwIfAborted()
    const pending = attaching.get(tabId) ?? releasing.get(tabId) ?? detaching.get(tabId)?.operation

    if (!pending) break
    await pending.catch(() => {})
  }
  const operation = attach(tabId, scope, check).finally(() => attaching.delete(tabId))

  attaching.set(tabId, operation)

  return operation
}

async function attach(tabId: number, scope?: ActiveScope, check?: AttachmentCheck) {
  const allowed = async () =>
    (!scope || scope.isCurrent()) &&
    !check?.signal.aborted &&
    (await mayAttach(tabId)) &&
    (!check || (!check.signal.aborted && (await check.mayUse()))) &&
    (!scope || scope.isCurrent())
  const release = () =>
    scope ? releaseDebuggerLink(tabId, scope.sessionKey) : detachDebugger(tabId, true)

  if (!(await allowed())) throw new Error('This tab is not available.')
  check?.signal.throwIfAborted()
  if (scope) {
    for (;;) {
      if (!scope.isCurrent()) throw new Error('This tab is not available.')
      check?.signal.throwIfAborted()
      const stopping = releasing.get(tabId) ?? detaching.get(tabId)?.operation

      if (stopping) {
        await stopping.catch(() => {})
        continue
      }
      const epoch = scope.releaseEpoch

      await rememberDebuggerLink(tabId, scope.sessionKey)
      if (!(await allowed().catch(() => false)) || check?.signal.aborted) {
        await release().catch(recordReleaseFailure)
        throw new Error('This tab is not available.')
      }
      if (scope.releaseEpoch === epoch) break
    }
  }
  if (attached.has(tabId)) return
  try {
    await chrome.debugger.attach({ tabId }, '1.3')
  } catch (error) {
    if (
      !(error instanceof Error) ||
      error.message !== `Another debugger is already attached to the tab with id: ${tabId}.`
    ) {
      if (scope) await release().catch(recordReleaseFailure)
      throw error
    }
  }
  attached.set(tabId, Symbol())
  recordDiag('info', `Debugger attached to tab ${tabId}`)
  if ((await allowed().catch(() => false)) && !check?.signal.aborted) return
  await release()
  throw new Error('This tab is not available.')
}

export async function detachDebugger(tabId: number, confirm = false): Promise<void> {
  let pending = detaching.get(tabId)

  if (!pending) {
    const attachment = attached.get(tabId)

    if (!attachment && !confirm) return
    markReleaseStarted(tabId)
    const operation = detach(tabId, attachment).finally(() => detaching.delete(tabId))

    pending = { attachment, operation }
    detaching.set(tabId, pending)
  }
  try {
    await pending.operation
  } catch (error) {
    if (!confirm) return
    if ((await chrome.debugger.getTargets()).some((tab) => tab.tabId === tabId && tab.attached))
      throw error
    await forgetAttachment(tabId, pending.attachment)
  }
}

async function detach(tabId: number, attachment: symbol | undefined) {
  try {
    await chrome.debugger.detach({ tabId })
  } catch (error) {
    if (!(error instanceof Error) || !/not attached|no tab with/i.test(error.message)) throw error
  }
  await forgetAttachment(tabId, attachment)
}

async function forgetAttachment(tabId: number, attachment: symbol | undefined) {
  if (attached.get(tabId) === attachment) {
    attached.delete(tabId)
    await forgetStoppedTab(tabId)
  }
  recordDiag('info', `Debugger detached from tab ${tabId}`)
}

function recordReleaseFailure() {
  recordDiag('warn', 'Chrome could not release a debugger. Try again.')
}

function markReleaseStarted(tabId: number) {
  const scope = scopes.get(tabId)

  if (scope) scope.releaseEpoch++
}

async function forgetStoppedTab(tabId: number) {
  if (chrome.storage?.session) await forgetDebuggerLinks(tabId).catch(recordReleaseFailure)
}

/** Ends one conversation's use of a tab, keeping the session another conversation still uses. */
export function releaseDebuggerLink(tabId: number, sessionKey?: string): Promise<void> {
  const previous = releasing.get(tabId) ?? Promise.resolve()

  markReleaseStarted(tabId)
  const operation = previous
    .catch(() => {})
    .then(async () => {
      if (await canReleaseDebugger(tabId, sessionKey)) await detachDebugger(tabId, true)
    })
    .finally(() => {
      if (releasing.get(tabId) === operation) releasing.delete(tabId)
    })

  releasing.set(tabId, operation)

  return operation
}

export async function releaseDebuggerLinks(sessionKey?: string): Promise<void> {
  const ids = new Set(await debuggerTabsToRelease(sessionKey))

  if (sessionKey === undefined) for (const id of attachedTabIds()) ids.add(id)
  await Promise.all(
    [...ids].map((tabId) => releaseDebuggerLink(tabId, sessionKey).catch(recordReleaseFailure)),
  )
}
