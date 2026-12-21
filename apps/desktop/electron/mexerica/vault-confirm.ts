// Confirm it is you (MEP-1568): before a Vault value is shown or an item is shared with more
// devices, the device itself asks (Touch ID on a Mac). One yes lasts five minutes for the same
// window and account, only in memory, and is forgotten when the screen locks, the Mac sleeps or
// the app quits. Taking access away never asks.
//
// A device with no way to ask goes on as before. Once this device could ask, a later "cannot ask"
// (Touch ID locked after failed tries, for one) is a no for the rest of the session, never a
// pass. A cancel, a refusal and an error are all a no: nothing is read.
import { VAULT_CONFIRM_DECLINED } from '../../src/mexerica/vault-confirm-contract.ts'

import type { VaultItemSummary } from '../../src/types/vault'

export const APPROVAL_MS = 5 * 60_000

/** yes: confirmed now or within the window; no: refused, cancelled or failed; noCheck: the
 *  device has no way to ask; cantAsk: it could ask before and cannot now. */
export type DeviceAnswer = 'yes' | 'no' | 'noCheck' | 'cantAsk'

export type ConfirmDeps = {
  /** Whether the device can ask now; throwing is a no, never a pass. */
  canAsk: () => boolean
  /** Resolves when the person confirmed; rejects on cancel, refusal or failure. */
  ask: (reason: string) => Promise<void>
  now: () => number
  /** Calls `forget` when the screen locks, the device sleeps or the app quits. */
  onLock: (forget: () => void) => void
}

export function deviceConfirm(deps: ConfirmDeps) {
  const approvals = new Map<string, number>()
  const asking = new Map<string, Promise<DeviceAnswer>>()
  let couldAsk = false
  let watching = false
  // Bumped on lock: a yes that arrives after the screen locked does not count.
  let generation = 0

  const forget = () => {
    generation++
    approvals.clear()
  }

  async function prompt(context: string, reason: string): Promise<DeviceAnswer> {
    let can: boolean

    try {
      can = deps.canAsk()
    } catch {
      return 'cantAsk'
    }
    if (!can) return couldAsk ? 'cantAsk' : 'noCheck'
    couldAsk = true
    const started = generation

    try {
      await deps.ask(reason)
    } catch {
      return 'no'
    }
    if (started !== generation) return 'no'
    approvals.set(context, deps.now() + APPROVAL_MS)

    return 'yes'
  }

  /** Asks unless a yes for this context is under five minutes old; one prompt at a time each. */
  async function check(context: string, reason: string): Promise<DeviceAnswer> {
    if (!watching) {
      watching = true
      deps.onLock(forget)
    }
    const until = approvals.get(context)

    if (until !== undefined && deps.now() < until) return 'yes'
    approvals.delete(context)
    const pending = asking.get(context)

    if (pending) return pending
    const answer = prompt(context, reason).finally(() => asking.delete(context))

    asking.set(context, answer)

    return answer
  }

  /** Goes on for yes and noCheck; rejects with the declined marker otherwise. */
  async function require(context: string, reason: string): Promise<void> {
    const answer = await check(context, reason)

    if (answer === 'no' || answer === 'cantAsk') throw new Error(VAULT_CONFIRM_DECLINED)
  }

  return { check, require, forget }
}

/** Whether sharing `name` with exactly `ids` gives it to a device it does not reach now. An
 *  item not listed, or changed since the window read it, counts as more. */
export function widensAccess(
  listed: VaultItemSummary[],
  name: string,
  ids: string[],
  seen: string,
): boolean {
  const now = listed.find((item) => item.name === name)

  if (!now || now.updatedAt !== seen) return true

  return ids.some((id) => !now.deviceIds.includes(id))
}

export type VaultGateDeps = {
  confirm: Pick<ReturnType<typeof deviceConfirm>, 'require'>
  /** Who is signed in, so a yes never carries over to another account. */
  account: () => Promise<string>
  items: () => Promise<VaultItemSummary[]>
  words: {
    show: (name: string) => string
    share: (name: string) => string
  }
}

/** The checks in front of the Vault's own IPC: showing a value, and sharing with more devices. */
export function vaultGate(d: VaultGateDeps) {
  const context = async (sender: number) => `${String(sender)}:${await d.account()}`

  return {
    /** Any other sentence the main process wants confirmed, under the same context. */
    require: async (sender: number, reason: string) =>
      d.confirm.require(await context(sender), reason),
    beforeShow: async (sender: number, name: string) =>
      d.confirm.require(await context(sender), d.words.show(name)),
    beforeShare: async (sender: number, name: string, ids: string[], seen: string) => {
      if (!widensAccess(await d.items(), name, ids, seen)) return
      await d.confirm.require(await context(sender), d.words.share(name))
    },
  }
}
