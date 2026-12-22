// The vault devices this app checked itself (MEP-658, MEP-697). A new item key is wrapped only for
// this device and the devices whose id and fingerprint the person compared here, at approval or
// with "Confirm this device"; never for a key the server lists and nobody here compared, nor for a
// compared key under another id. A device left out waits: what it missed reaches it once the
// person confirms it. A compared device that leaves the vault is forgotten here.
import path from 'node:path'

import { signedIn } from '../account-request.ts'
import { buildAtlasError } from '../atlas/error.ts'
import { readYaml, writeYaml } from '../auth/yaml-file.ts'
import { DESKTOP_CONFIG_PATH } from '../cli-config-path.ts'
import { fingerprint, publicKeyFromPrivate } from '../vault/crypto.ts'

type Listed = { id: string; publicKey: string }
type Own = { deviceId: string; privateKey: Buffer }
type Key = { deviceId: string; wrapped: string }
export type TrustRecord = {
  /** Fingerprints the person compared on this device. */
  trusted?: string[]
  /** Per device left out, what it missed: `item:<name>` or `entry:<id>`. */
  waiting?: Record<string, string[]>
  /** Per device, the fingerprints compared for it here, so a removal drops what was compared. */
  bound?: Record<string, string[]>
}

export const printOf = (publicKey: string) => fingerprint(Buffer.from(publicKey, 'base64'))

/** A device as compared here: its id with the fingerprint shown. */
export const pairOf = (device: Listed) => `${device.id}\t${printOf(device.publicKey)}`

/**
 * Splits `listed` into the devices a new key may be wrapped for and the ones left out. The server
 * listing this device with a key it does not hold is refused: wrapping for it would lose the item.
 */
export function splitByTrust<D extends Listed>(
  listed: D[],
  own: Own,
  trusted: ReadonlySet<string>,
) {
  // `trusted` holds pairs (`pairOf`): the same key under another id is not trusted.
  const mine = fingerprint(publicKeyFromPrivate(own.privateKey))
  const to: D[] = []
  const left: D[] = []

  for (const device of listed) {
    const print = printOf(device.publicKey)

    if (device.id === own.deviceId && print !== mine)
      throw buildAtlasError(
        'The server lists this device with a key it does not hold.',
        'vault_desktop',
      )
    if (device.id === own.deviceId || trusted.has(pairOf(device))) to.push(device)
    else left.push(device)
  }

  return { to, left }
}

async function file(forUser?: string) {
  const userId = forUser ?? (await signedIn()).userId

  if (!userId) throw buildAtlasError('Sign in again to use the vault.', 'vault_desktop')

  return path.join(path.dirname(DESKTOP_CONFIG_PATH), `vault-trust-${userId}.yaml`)
}

let saving: Promise<unknown> = Promise.resolve()

/** Rejects when the device's yes no longer holds; else the account it was given to (MEP-1568). */
type Ready = () => Promise<{ userId: string | null } | undefined>

/** One change at a time, on what the file holds now. With `ready`, the file is that account's and
 *  the yes is checked again once the new content is ready, right before it takes the file's place. */
function update<T>(
  change: (now: TrustRecord) => { next: TrustRecord; out: T },
  forUser?: string,
  ready?: Ready,
): Promise<T> {
  const done = saving.then(async () => {
    const at = await file(forUser ?? (await ready?.())?.userId ?? undefined)
    const { next, out } = change((await readYaml<TrustRecord>(at)) ?? {})

    await writeYaml(at, next, ready)

    return out
  })

  saving = done.catch(() => null)

  return done
}

/** The pairs (`pairOf`) compared here. */
export async function trustedPairs(): Promise<Set<string>> {
  const { bound = {} } = (await readYaml<TrustRecord>(await file())) ?? {}

  return new Set(Object.entries(bound).flatMap(([id, prints]) => prints.map((p) => `${id}\t${p}`)))
}

export const trustPrint = (print: string, deviceId: string, ready?: Ready) =>
  update(
    (now) => {
      const bound = { ...now.bound }

      bound[deviceId] = [...new Set([...(bound[deviceId] ?? []), print])]

      return {
        next: { ...now, trusted: [...new Set([...(now.trusted ?? []), print])], bound },
        out: undefined,
      }
    },
    undefined,
    ready,
  )

/** What `deviceId` missed while it was not confirmed here. */
export async function waitingFor(deviceId: string, forUser?: string): Promise<string[]> {
  return ((await readYaml<TrustRecord>(await file(forUser))) ?? {}).waiting?.[deviceId] ?? []
}

/** Takes `refs` off what `deviceId` missed: the ones handed over, or no longer there to hand. */
export const doneWaiting = (deviceId: string, refs: string[], forUser?: string) =>
  update((now) => {
    const { [deviceId]: was = [], ...rest } = now.waiting ?? {}
    const left = was.filter((ref) => !refs.includes(ref))

    return {
      next: { ...now, waiting: left.length ? { ...rest, [deviceId]: left } : rest },
      out: undefined,
    }
  }, forUser)

const addWaiting = (deviceIds: string[], ref: string) =>
  update((now) => {
    const waiting = { ...now.waiting }

    for (const id of deviceIds) waiting[id] = [...new Set([...(waiting[id] ?? []), ref])]

    return { next: { ...now, waiting }, out: undefined }
  })

/** The devices in `listed` a new key for `ref` may be wrapped for; the rest wait for it. */
export async function confirmedFor<D extends Listed>(listed: D[], own: Own, ref: string) {
  const { to, left } = splitByTrust(listed, own, await trustedPairs())

  if (left.length)
    await addWaiting(
      left.map((d) => d.id),
      ref,
    )

  return to
}

/**
 * The wraps for each of `deviceIds` that is enrolled: the one `kept` has, or a `fresh` one for a
 * device confirmed here. `own` reads this device as stored, its private key in base64.
 */
export async function keysFor<D extends Listed & { state: string; computer?: boolean }>(
  listed: D[],
  at: {
    deviceIds: string[]
    kept: Key[]
    own: () => Promise<{ deviceId: string; privateKey: string } | null>
    fresh: (device: D) => string
    ref: string
  },
): Promise<Key[]> {
  const stored = await at.own()

  if (!stored)
    throw buildAtlasError(
      'Approve this device from a device already in your vault first.',
      'vault_desktop',
    )
  const own = { deviceId: stored.deviceId, privateKey: Buffer.from(stored.privateKey, 'base64') }
  const asked = listed.filter((d) => d.state === 'enrolled' && at.deviceIds.includes(d.id))
  const keptFor = (d: D) => at.kept.find((k) => k.deviceId === d.id)
  const confirmed = await confirmedFor(
    asked.filter((d) => !keptFor(d)),
    own,
    at.ref,
  )

  const keys = asked.flatMap((d) => {
    const kept = keptFor(d)

    if (kept) return [kept]

    return confirmed.includes(d) ? [{ deviceId: d.id, wrapped: at.fresh(d) }] : []
  })

  if (
    !asked.some(
      (d) =>
        (d.computer === false || (d.computer === undefined && d.id === own.deviceId)) &&
        keys.some((k) => k.deviceId === d.id),
    )
  )
    throw buildAtlasError('Keep a personal device selected', 'vault_personal_reader_required')

  return keys
}

/**
 * Removing a device here takes back the trust in the keys compared for it and what it was waiting
 * for, whatever key the list shows then: listed again later, it is not trusted until compared again.
 */
export async function untrust(deviceId: string, listed: Listed[]) {
  const device = listed.find((d) => d.id === deviceId)

  await update((now) => {
    const { [deviceId]: _dropped, ...waiting } = now.waiting ?? {}
    const { [deviceId]: compared = [], ...bound } = now.bound ?? {}
    const gone = new Set([...compared, ...(device ? [printOf(device.publicKey)] : [])])
    const trusted = (now.trusted ?? []).filter((p) => !gone.has(p))

    return { next: { ...now, trusted, waiting, bound }, out: undefined }
  })
}

/**
 * Forgets the compared devices a current, complete list of `userId`'s vault no longer has, and what
 * they were waiting for: removed on another device, they are not trusted if they come back. Only
 * this app's record changes; no item or entry is touched, and nothing is sent. A list that is not
 * well formed, or not this vault's (this device missing from it, or not enrolled), proves nothing
 * and changes nothing; a failed request never gets here. A device that is
 * offline is still listed, so it keeps its trust.
 */
export async function forgetAbsent(
  listed: (Listed & { state: string })[],
  userId: string,
  ownId: string,
) {
  const valid =
    Array.isArray(listed) &&
    listed.every(
      (d) =>
        typeof d?.id === 'string' && typeof d.publicKey === 'string' && typeof d.state === 'string',
    )

  if (!valid || !listed.some((d) => d.id === ownId && d.state === 'enrolled')) return []
  const present = new Set(listed.map((d) => d.id))

  return update((now) => {
    const gone = Object.keys(now.bound ?? {}).filter((id) => id !== ownId && !present.has(id))

    if (!gone.length) return { next: now, out: gone }
    const bound = { ...now.bound }
    const waiting = { ...now.waiting }
    const prints = new Set<string>()

    for (const id of gone) {
      for (const p of bound[id] ?? []) prints.add(p)
      delete bound[id]
      delete waiting[id]
    }
    const kept = new Set(Object.values(bound).flat())
    const trusted = (now.trusted ?? []).filter((p) => !prints.has(p) || kept.has(p))

    return { next: { ...now, trusted, waiting, bound }, out: gone }
  }, userId)
}
