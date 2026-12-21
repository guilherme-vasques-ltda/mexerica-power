// Confirm it is you (MEP-1568): before a Vault value is shown or an item is shared with more
// devices, the device itself asks (Touch ID on a Mac). One yes lasts five minutes for the same
// window and account, only in memory, and is forgotten when the screen locks, the Mac sleeps or
// the app quits. Taking access away never asks.
//
// A device with no way to ask goes on as before. Once this device could ask, a later "cannot ask"
// (Touch ID locked after failed tries, for one) is a no for the rest of the session, never a
// pass. A cancel, a refusal and an error are all a no: nothing is handed over. A yes holds only
// while the screen stays unlocked and the account stays the same, up to the moment the value is
// handed over (`still`). A write takes the account `still` resolves with and goes out with no wait
// in between, so a lock, a sleep or another account before that point means nothing is sent; a
// request already sent is not called back.
import { VAULT_CONFIRM_DECLINED } from '../../src/mexerica/vault-confirm-contract.ts'

import type { VaultItemSummary } from '../../src/types/vault'
import type { SignedIn } from '../account-request.ts'

export const APPROVAL_MS = 5 * 60_000

/** yes: confirmed now or within the window; no: refused, cancelled or failed; noCheck: the
 *  device has no way to ask; cantAsk: it could ask before and cannot now. */
/** A yes as given: the lock period it belongs to, and when it ends. */
export type Grant = { generation: number; until: number }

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
  // One system prompt at a time, whatever the window or account.
  let line: Promise<unknown> = Promise.resolve()

  const forget = () => {
    generation++
    approvals.clear()
    asking.clear()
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
    const turn = line.then(() =>
      started === generation ? deps.ask(reason) : Promise.reject(new Error(VAULT_CONFIRM_DECLINED)),
    )

    line = turn.catch(() => {})
    try {
      await turn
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
    const answer = prompt(context, reason).finally(() => {
      if (asking.get(context) === answer) asking.delete(context)
    })

    asking.set(context, answer)

    return answer
  }

  /** Goes on for yes and noCheck; rejects with the declined marker otherwise. Resolves with the
   *  grant `holds` checks right before the value or access is handed over. */
  async function require(context: string, reason: string): Promise<Grant> {
    const started = generation
    const answer = await check(context, reason)

    // A yes reused from earlier keeps the end it was given: five minutes from that yes.
    const until = answer === 'yes' ? approvals.get(context) : deps.now() + APPROVAL_MS

    if (answer === 'no' || answer === 'cantAsk' || started !== generation || until === undefined)
      throw new Error(VAULT_CONFIRM_DECLINED)

    return { generation: started, until }
  }

  /** Whether the screen has not locked, nor the device slept, and five minutes have not passed. */
  const holds = (grant: Grant) => grant.generation === generation && deps.now() < grant.until

  return { check, require, forget, holds }
}

/** Whether saving `name` for exactly `ids` gives it to a device it does not reach now. A new
 *  item reaches only this device; one changed since the window read it is refused by the server,
 *  so only the devices that hold it now count. */
export function widensAccess(
  listed: VaultItemSummary[],
  name: string,
  ids: string[],
  own: string | null,
): boolean {
  const now = listed.find((item) => item.name === name)
  const reach = now ? now.deviceIds : own ? [own] : []

  return ids.some((id) => !reach.includes(id))
}

/** Who a yes was given to: the session's epoch grows with every change. */
type Who = { readonly epoch: number; readonly userId: string | null }

const whoKey = (who: Who) => `${String(who.epoch)}:${who.userId ?? ''}`

export type VaultGateDeps<A extends Who = SignedIn> = {
  confirm: Pick<ReturnType<typeof deviceConfirm>, 'require' | 'holds'>
  /** Who is signed in, so a yes never carries over to another account. */
  account: () => Promise<A>
  items: () => Promise<VaultItemSummary[]>
  /** This device's id in the vault, null before it enrolls. */
  own: () => Promise<string | null>
  words: {
    show: (name: string) => string
    share: (name: string) => string
  }
}

/** Rejects with the declined marker unless the yes still holds: same lock period, same account,
 *  within five minutes. Resolves with that account, the one a write goes out under right away;
 *  undefined when nothing was asked. */
export type Still<A extends Who = SignedIn> = () => Promise<A | undefined>

const nothingAsked = async (): Promise<undefined> => undefined

/** The checks in front of the Vault's IPC: showing a value, and saving or sharing it with more
 *  devices. Each resolves with `still`, to call right before the value or access is handed over. */
export function vaultGate<A extends Who = SignedIn>(d: VaultGateDeps<A>) {
  /** `since`: the account read before what is about to be shown was read, when it was. */
  async function require(sender: number, reason: string, since?: A): Promise<Still<A>> {
    const account = since ?? (await d.account())
    const grant = await d.confirm.require(`${String(sender)}:${whoKey(account)}`, reason)

    return async () => {
      const now = await d.account()

      if (!d.confirm.holds(grant) || whoKey(now) !== whoKey(account))
        throw new Error(VAULT_CONFIRM_DECLINED)

      return now
    }
  }

  return {
    account: d.account,
    require,
    beforeShow: (sender: number, name: string) => require(sender, d.words.show(name)),
    /** Saving or sharing `name` for exactly `ids`: asks only when a device gets it anew. */
    beforeShare: async (sender: number, name: string, ids: string[]): Promise<Still<A>> => {
      const [listed, own] = await Promise.all([d.items(), d.own()])

      if (!widensAccess(listed, name, ids, own)) return nothingAsked

      return require(sender, d.words.share(name))
    },
  }
}
