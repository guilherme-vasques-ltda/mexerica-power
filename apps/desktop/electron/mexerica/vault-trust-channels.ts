// "Confirm this device" (MEP-658): after the person compares the code on both screens, this app
// trusts that device's key and gives it what it missed while it was not confirmed here.
import { signedIn } from '../account-request.ts'
import { allItems, devices, fail, loadDevice, shareItem } from '../vault/vault.ts'

import { createEntryClient } from './vault-entries/client.ts'
import {
  forgetAbsent,
  pairOf,
  printOf,
  takeWaiting,
  trustPrint,
  trustedPairs,
} from './vault-trust.ts'

type Deps = {
  devices: typeof devices
  allItems: typeof allItems
  shareItem: typeof shareItem
  entries: Pick<ReturnType<typeof createEntryClient>, 'read' | 'save'>
}

/** What it missed is handed over as far as it goes; an item changed or gone since is skipped. */
export async function confirmDevice(deviceId: string, confirmed: string, deps: Partial<Deps> = {}) {
  const d: Deps = { devices, allItems, shareItem, entries: createEntryClient(), ...deps }
  const target = (await d.devices()).find((x) => x.id === deviceId)

  if (target?.state !== 'enrolled' || printOf(target.publicKey) !== confirmed)
    throw fail('That device’s key changed since you compared it. Nothing was confirmed.')
  await trustPrint(confirmed, deviceId)
  const missed = await takeWaiting(deviceId)
  const items = missed.some((ref) => ref.startsWith('item:')) ? await d.allItems() : []
  let handed = 0

  for (const ref of missed) {
    const [kind, name] = [ref.slice(0, ref.indexOf(':')), ref.slice(ref.indexOf(':') + 1)]
    const done =
      kind === 'item'
        ? await handItem(d, items, name, deviceId)
        : await handEntry(d, name, deviceId)

    if (done) handed++
  }

  return handed
}

async function handItem(
  d: Deps,
  items: Awaited<ReturnType<typeof allItems>>,
  name: string,
  to: string,
) {
  const found = items.find((i) => i.name === name)

  if (!found || found.deviceIds.includes(to)) return false

  return d.shareItem(name, [...found.deviceIds, to], found.updatedAt).then(
    () => true,
    () => false,
  )
}

async function handEntry(d: Deps, id: string, to: string) {
  const read = await d.entries.read(id).catch(() => null)

  if (!read || read.deviceIds.includes(to)) return false

  return d.entries
    .save(read.entry, { id, revision: read.revision, deviceIds: [...read.deviceIds, to] })
    .then(
      () => true,
      () => false,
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

  if (same && own) await forgetAbsent(listed, before.userId as string, own.deviceId)
  const trusted = await trustedPairs()

  return listed.filter((d) => d.id === own?.deviceId || trusted.has(pairOf(d))).map((d) => d.id)
}

export const vaultTrustChannels = {
  'vault:confirmedDevices': () => confirmedDeviceIds(),
  'vault:confirmDevice': (_e: unknown, deviceId: string, confirmed: string) =>
    confirmDevice(deviceId, confirmed),
}
