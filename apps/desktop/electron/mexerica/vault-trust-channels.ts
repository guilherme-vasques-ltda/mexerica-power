// "Confirm this device" (MEP-658): after the person compares the code on both screens, this app
// trusts that device's key and gives it what it missed while it was not confirmed here.
import { signedIn } from '../account-request.ts'
import { allItems, devices, fail, loadDevice, shareItem } from '../vault/vault.ts'

import { createEntryClient } from './vault-entries/client.ts'
import {
  forgetAbsent,
  pairOf,
  printOf,
  waitingFor,
  doneWaiting,
  trustPrint,
  trustedPairs,
} from './vault-trust.ts'

import type { Ready } from '../vault/vault.ts'

type Deps = {
  /** Asks the device before the compared one gets anything (MEP-1568); `still` right before
   *  trusting it and at the start of each write that hands it something. */
  confirm: (device: string) => Promise<Ready>
  devices: typeof devices
  allItems: typeof allItems
  shareItem: typeof shareItem
  entries: Pick<ReturnType<typeof createEntryClient>, 'read' | 'save'>
}

/** What it missed is handed over as far as it goes; an item changed or gone since is skipped. */
export async function confirmDevice(deviceId: string, confirmed: string, deps: Partial<Deps> = {}) {
  const d: Deps = {
    confirm: async () => async () => {},
    devices,
    allItems,
    shareItem,
    entries: createEntryClient(),
    ...deps,
  }
  const target = (await d.devices()).find((x) => x.id === deviceId)

  if (target?.state !== 'enrolled' || printOf(target.publicKey) !== confirmed)
    throw fail('That device’s key changed since you compared it. Nothing was confirmed.')
  const still = await d.confirm(target.name)
  const forUser = (await still())?.userId ?? undefined

  await trustPrint(confirmed, deviceId, still)
  const missed = await waitingFor(deviceId, forUser)
  const items = missed.some((ref) => ref.startsWith('item:')) ? await d.allItems() : []
  // Off the list only once handed over or gone: what a lock or a failure stopped keeps waiting.
  const done: string[] = []
  let handed = 0

  try {
    for (const ref of missed) {
      await still()
      const [kind, name] = [ref.slice(0, ref.indexOf(':')), ref.slice(ref.indexOf(':') + 1)]
      const result =
        kind === 'item'
          ? await handItem(d, items, name, deviceId, still)
          : await handEntry(d, name, deviceId, still)

      if (result !== 'failed') done.push(ref)
      if (result === 'handed') handed++
    }
  } finally {
    if (done.length) await doneWaiting(deviceId, done, forUser)
  }

  return handed
}

type Handed = 'handed' | 'gone' | 'failed'

async function handItem(
  d: Deps,
  items: Awaited<ReturnType<typeof allItems>>,
  name: string,
  to: string,
  still: Ready,
): Promise<Handed> {
  const found = items.find((i) => i.name === name)

  if (!found || found.deviceIds.includes(to)) return 'gone'

  return d.shareItem(name, [...found.deviceIds, to], found.updatedAt, still).then(
    () => 'handed',
    () => 'failed',
  )
}

async function handEntry(d: Deps, id: string, to: string, still: Ready): Promise<Handed> {
  const read = await d.entries.read(id).catch(() => null)

  if (!read) return 'failed'
  if (read.deviceIds.includes(to)) return 'gone'

  return d.entries
    .save(read.entry, { id, revision: read.revision, deviceIds: [...read.deviceIds, to] }, still)
    .then(
      () => 'handed',
      () => 'failed',
    )
}

/**
 * The listed devices new keys go to: this one and the ones confirmed here. Read when the Vault
 * opens; a compared device the list no longer has is forgotten then (`forgetAbsent`), only when
 * the list was read whole for the same signed-in person on the same server.
 */
export async function confirmedDeviceIds(): Promise<string[]> {
  const before = await signedIn()
  const [listed, own] = await Promise.all([devices(), loadDevice()])
  const after = await signedIn()
  const same = before.userId && before.userId === after.userId && before.api === after.api

  if (same && own) await forgetAbsent(listed, before.userId, own.deviceId)
  const trusted = await trustedPairs()

  return listed.filter((d) => d.id === own?.deviceId || trusted.has(pairOf(d))).map((d) => d.id)
}

export const vaultTrustChannels = {
  'vault:confirmedDevices': () => confirmedDeviceIds(),
  'vault:confirmDevice': (e: { sender: { id: number } }, deviceId: string, confirmed: string) =>
    confirmDevice(deviceId, confirmed, {
      confirm: async (device) =>
        (await import('./vault-confirm-live.ts')).confirmTrust(e.sender.id, device),
    }),
}
