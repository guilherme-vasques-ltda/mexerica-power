// Keeps the Vault key's reach whole on a device that holds it (MEP-1017). It trusts the devices
// the Vault key endorses, takes into this device the items and entries it reads only through the
// Vault key, and wraps for the Vault key what this device reads and the Vault key does not yet
// reach. The same item or entry key is wrapped again; nothing is decrypted beyond its key.
import { call } from '../../atlas/client.ts'
import { publicKeyFromPrivate, unwrap, wrap } from '../../vault/crypto.ts'
import { allItems, devices } from '../../vault/vault.ts'
import { openPart, sealPart, unwrapEntryKey, wrapEntryKey } from '../vault-entries/seal.ts'
import { printOf, trustPrint, trustedPairs } from '../vault-trust.ts'

import { endorsementMatches } from './crypto.ts'

import type { ListedWrap, OldWraps, PasswordRecord, Wrap } from './api.ts'

type Key = { deviceId: string; wrapped: string }
type Own = { deviceId: string; privateKey: Buffer }
type Entry = {
  id: string
  revision: number
  summary: string
  body: string
  keys: Key[]
  rekey?: boolean
}

export type SyncDeps = {
  call: typeof call
  devices: typeof devices
  items: typeof allItems
  trusted: typeof trustedPairs
  trust: typeof trustPrint
}

const live: SyncDeps = { call, devices, items: allItems, trusted: trustedPairs, trust: trustPrint }
const once = { retry: false } as const

/** Trusts here each enrolled device the Vault key endorses: the server cannot forge one. */
export async function trustEndorsed(
  record: PasswordRecord,
  vaultKey: Buffer,
  at: { userId: string; ownId: string },
  deps: Pick<SyncDeps, 'devices' | 'trusted' | 'trust'> = live,
) {
  const listed = await deps.devices()
  const trusted = await deps.trusted()
  let added = 0

  for (const { deviceId, mac } of record.endorsements) {
    const device = listed.find((one) => one.id === deviceId && one.state === 'enrolled')

    if (!device || device.id === at.ownId || device.computer) continue
    if (trusted.has(`${device.id}\t${printOf(device.publicKey)}`)) continue
    if (
      !endorsementMatches(vaultKey, mac, {
        userId: at.userId,
        deviceId: device.id,
        devicePublicKey: device.publicKey,
      })
    )
      continue
    await deps.trust(printOf(device.publicKey), device.id)
    added++
  }

  return added
}

/**
 * What a new Vault key takes over from the old one: each wrap the old key opens, wrapped again for
 * the new one at the revision it had, so a stale one stays stale; and the ones it does not open,
 * which reach nothing under any key.
 */
export function rewrap(
  known: ListedWrap[],
  userId: string,
  oldKey: Buffer,
  publicKey: Buffer,
): OldWraps {
  const out: OldWraps = { wraps: [], unopened: [] }

  for (const { target, ref, revision, wrapped } of known) {
    const bound = { userId, id: ref }
    let key: Buffer

    try {
      key =
        target === 'item' ? unwrap(wrapped, ref, oldKey) : unwrapEntryKey(wrapped, bound, oldKey)
    } catch {
      out.unopened.push({ target, ref, revision })
      continue
    }
    out.wraps.push({
      target,
      ref,
      revision,
      wrapped: target === 'item' ? wrap(key, ref, publicKey) : wrapEntryKey(key, bound, publicKey),
    })
  }

  return out
}

/** Whether this device does not read some item or entry of `wraps`, or cannot tell. */
export async function someUnread(
  ownId: string,
  wraps: Wrap[],
  deps: Pick<SyncDeps, 'call' | 'items'> = live,
) {
  const [items, entries] = await Promise.all([
    deps.items(),
    deps
      .call<{ entries: Entry[] }>('GET', '/mexerica-vault/entries')
      .then((found) => found.entries)
      .catch(() => []),
  ])
  const read = new Set([
    ...items.filter((one) => one.deviceIds.includes(ownId)).map((one) => `item:${one.name}`),
    ...entries
      .filter((one) => one.keys.some((key) => key.deviceId === ownId))
      .map((one) => `entry:${one.id}`),
  ])

  return wraps.some((one) => !read.has(`${one.target}:${one.ref}`))
}

export function vaultSync(deps: Partial<SyncDeps> = {}) {
  const d = { ...live, ...deps }

  async function items(
    own: Own,
    vault: { privateKey: Buffer; publicKey: Buffer },
    known: Map<string, ListedWrap>,
  ) {
    const out: Wrap[] = []
    let healed = 0
    const ownPublic = publicKeyFromPrivate(own.privateKey)

    for (const summary of await d.items()) {
      const name = summary.name
      const held = known.get(`item:${name}`)
      const mine = summary.deviceIds.includes(own.deviceId)
      const fresh = held && !held.stale && held.revision === summary.updatedAt

      if (mine && fresh) continue
      if (!mine && !(held && !held.stale)) continue
      try {
        const { item } = await d.call<{
          item: { ciphertext: string; keys: Key[]; updatedAt: string }
        }>('GET', `/vault/items/${name}`)
        const ownKey = item.keys.find((key) => key.deviceId === own.deviceId)
        const itemKey = ownKey
          ? unwrap(ownKey.wrapped, name, own.privateKey)
          : unwrap(held!.wrapped, name, vault.privateKey)
        let revision = item.updatedAt

        if (!ownKey) {
          const saved = await d.call<{ item: { updatedAt: string } }>(
            'PUT',
            `/vault/items/${name}`,
            {
              ciphertext: item.ciphertext,
              keys: [
                ...item.keys,
                { deviceId: own.deviceId, wrapped: wrap(itemKey, name, ownPublic) },
              ],
              updatedAt: item.updatedAt,
            },
            once,
          )

          revision = saved.item.updatedAt
          healed++
        }
        out.push({
          target: 'item',
          ref: name,
          revision,
          wrapped: wrap(itemKey, name, vault.publicKey),
        })
      } catch {
        // Changed or unreadable meanwhile: the next pass takes it again.
      }
    }

    return { out, healed }
  }

  async function entries(
    userId: string,
    own: Own,
    vault: { privateKey: Buffer; publicKey: Buffer },
    known: Map<string, ListedWrap>,
  ) {
    const out: Wrap[] = []
    let healed = 0
    const listed = await d
      .call<{ entries: Omit<Entry, 'body'>[] }>('GET', '/mexerica-vault/entries')
      .then((found) => found.entries)
      .catch(() => [])
    const ownPublic = publicKeyFromPrivate(own.privateKey)

    for (const summary of listed) {
      // One a departed device held waits for a new key (rotateLeft), never this same one again.
      if (summary.rekey) continue
      const held = known.get(`entry:${summary.id}`)
      const ownKey = summary.keys.find((key) => key.deviceId === own.deviceId)
      const fresh = held && !held.stale && held.revision === String(summary.revision)

      if (ownKey ? fresh : !(held && !held.stale)) continue
      const bound = { userId, id: summary.id }

      try {
        if (ownKey) {
          const key = unwrapEntryKey(ownKey.wrapped, bound, own.privateKey)

          out.push({
            target: 'entry',
            ref: summary.id,
            revision: String(summary.revision),
            wrapped: wrapEntryKey(key, bound, vault.publicKey),
          })
          continue
        }
        const { entry } = await d.call<{ entry: Entry }>(
          'GET',
          `/mexerica-vault/entries/${summary.id}`,
        )
        const key = unwrapEntryKey(held!.wrapped, bound, vault.privateKey)
        const next = entry.revision + 1
        const reseal = (purpose: 'summary' | 'body', sealed: string) =>
          sealPart(key, purpose, bound, next, openPart(key, purpose, bound, entry.revision, sealed))
        const body = openPart(key, 'body', bound, entry.revision, entry.body)
        const file = (JSON.parse(body.toString('utf8')) as { file?: { object?: string } }).file
          ?.object

        await d.call(
          'PUT',
          `/mexerica-vault/entries/${summary.id}`,
          {
            summary: reseal('summary', entry.summary),
            body: reseal('body', entry.body),
            keys: [
              ...entry.keys,
              { deviceId: own.deviceId, wrapped: wrapEntryKey(key, bound, ownPublic) },
            ],
            revision: entry.revision,
            files: file ? [file] : [],
          },
          once,
        )
        healed++
        out.push({
          target: 'entry',
          ref: summary.id,
          revision: String(next),
          wrapped: wrapEntryKey(key, bound, vault.publicKey),
        })
      } catch {
        // Changed or unreadable meanwhile: the next pass takes it again.
      }
    }

    return { out, healed }
  }

  /** One pass; returns how many it took into this device and the wraps it wrote. */
  return async function sync(
    at: { userId: string; own: Own; vault: { privateKey: Buffer; publicKey: Buffer } },
    known: ListedWrap[],
    putWraps: (wraps: Wrap[]) => Promise<void>,
  ) {
    const index = new Map(known.map((one) => [`${one.target}:${one.ref}`, one]))
    const fromItems = await items(at.own, at.vault, index)
    const fromEntries = await entries(at.userId, at.own, at.vault, index)
    const wraps = [...fromItems.out, ...fromEntries.out]

    if (wraps.length) await putWraps(wraps)

    return { healed: fromItems.healed + fromEntries.healed, wrapped: wraps.length }
  }
}
