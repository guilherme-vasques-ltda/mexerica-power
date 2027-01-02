// Which recording holds each tab's debugger, from its attach to its detach (MEP-804). A Vault
// setup window opening ends them all (capture-guard.ts); a recording that resumes after that,
// once the tab records anew, owns nothing: it never touches the new one's listeners, commands or
// debugger. Tabs are held weakly, so a closed tab is never kept alive here.
import { HELD_REASON, onHold, quietly } from './capture-guard.ts'

type Listener = (event: unknown, method: string, params: Record<string, unknown>) => void
/** What this needs of a tab's debugger (browser-recording.ts). */
type Debugger = {
  attach(version: string): void
  detach(): void
  isAttached(): boolean
  sendCommand(method: string, params?: object): Promise<unknown>
  on(event: 'message', listener: Listener): unknown
  off(event: 'message', listener: Listener): unknown
}

/** Each tab's owner, and how to end it at once. */
const owners = new WeakMap<object, { owner: object; end: () => void }>()
const refs = new WeakMap<object, WeakRef<object>>()
const tabs = new Set<WeakRef<object>>()

/** Makes `owner` the one recording of `tab`; `end` drops it when a setup window opens. */
export function own(tab: object, owner: object, end: () => void): void {
  // Tabs closed since go: what stays listed is a few weak references at most.
  for (const known of tabs) if (!known.deref()) tabs.delete(known)
  const ref = refs.get(tab) ?? new WeakRef(tab)

  refs.set(tab, ref)
  owners.set(tab, { owner, end })
  tabs.add(ref)
}

/** Whether `owner` still holds the tab, or, without one, whether anyone does. */
export const owns = (tab: object, owner?: object) =>
  owner ? owners.get(tab)?.owner === owner : owners.has(tab)

/** Gives the tab up when `owner` still holds it; whether it did, so its debugger is its to let go. */
export function disown(tab: object, owner: object): boolean {
  if (!owns(tab, owner)) return false
  owners.delete(tab)
  const ref = refs.get(tab)

  if (ref) tabs.delete(ref)

  return true
}

/**
 * Ends the tab's recording, if any, at once, as browser-recording.ts's `discardRecording`: the tab
 * is closed or destroyed, and its listeners, video helper and timer go now, keeping it no more.
 */
export function endOwner(tab: object): void {
  const found = owners.get(tab)

  if (found) quietly(found.end)
}

/** The debugger as `owner` may use it: once it no longer holds the tab, nothing reaches the tab. */
export function ownedDebugger(tab: object, owner: object, debug: Debugger): Debugger {
  const still = () => owns(tab, owner)

  return {
    attach: (version) => {
      debug.attach(version)
    },
    detach: () => {
      if (still()) debug.detach()
    },
    isAttached: () => still() && debug.isAttached(),
    sendCommand: (method, params) =>
      still() ? debug.sendCommand(method, params) : Promise.reject(new Error(HELD_REASON)),
    on: (event, listener) => (still() ? debug.on(event, listener) : undefined),
    off: (event, listener) => debug.off(event, listener),
  }
}

onHold(() => {
  for (const ref of tabs) {
    const tab = ref.deref()
    const found = tab && owners.get(tab)

    if (found) quietly(found.end)
    else tabs.delete(ref)
  }
})
