// The vault devices this app checked itself (MEP-658). A new item key is wrapped only for this
// device and the ones whose fingerprint the person compared here, at approval or with "Confirm
// this device"; never for a key the server lists and nobody here compared. A device left out
// waits: what it missed reaches it once the person confirms it.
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

/**
 * Splits `listed` into the devices a new key may be wrapped for and the ones left out. The server
 * listing this device with a key it does not hold is refused: wrapping for it would lose the item.
 */
export function splitByTrust<D extends Listed>(
  listed: D[],
  own: Own,
  trusted: ReadonlySet<string>,
) {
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
    if (device.id === own.deviceId || trusted.has(print)) to.push(device)
    else left.push(device)
  }

  return { to, left }
}

async function file() {
  const { userId } = await signedIn()

  if (!userId) throw buildAtlasError('Sign in again to use the vault.', 'vault_desktop')

  return path.join(path.dirname(DESKTOP_CONFIG_PATH), `vault-trust-${userId}.yaml`)
}

let saving: Promise<unknown> = Promise.resolve()

/** One change at a time, on what the file holds now. */
function update<T>(change: (now: TrustRecord) => { next: TrustRecord; out: T }): Promise<T> {
  const done = saving.then(async () => {
    const at = await file()
    const { next, out } = change((await readYaml<TrustRecord>(at)) ?? {})

    await writeYaml(at, next)

    return out
  })

  saving = done.catch(() => null)

  return done
}

export async function trustedPrints(): Promise<Set<string>> {
  return new Set(((await readYaml<TrustRecord>(await file())) ?? {}).trusted ?? [])
}

export const trustPrint = (print: string, deviceId?: string) =>
  update((now) => {
    const bound = { ...now.bound }

    if (deviceId) bound[deviceId] = [...new Set([...(bound[deviceId] ?? []), print])]

    return {
      next: { ...now, trusted: [...new Set([...(now.trusted ?? []), print])], bound },
      out: undefined,
    }
  })

/** What `deviceId` missed while it was not confirmed here, taken off the list. */
export const takeWaiting = (deviceId: string) =>
  update((now) => {
    const { [deviceId]: out = [], ...rest } = now.waiting ?? {}

    return { next: { ...now, waiting: rest }, out }
  })

const addWaiting = (deviceIds: string[], ref: string) =>
  update((now) => {
    const waiting = { ...now.waiting }

    for (const id of deviceIds) waiting[id] = [...new Set([...(waiting[id] ?? []), ref])]

    return { next: { ...now, waiting }, out: undefined }
  })

/** The devices in `listed` a new key for `ref` may be wrapped for; the rest wait for it. */
export async function confirmedFor<D extends Listed>(listed: D[], own: Own, ref: string) {
  const { to, left } = splitByTrust(listed, own, await trustedPrints())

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
export async function keysFor<D extends Listed & { state: string }>(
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

  return asked.flatMap((d) => {
    const kept = keptFor(d)

    if (kept) return [kept]

    return confirmed.includes(d) ? [{ deviceId: d.id, wrapped: at.fresh(d) }] : []
  })
}

/**
 * Removing a device here takes back the trust in the keys compared for it and what it was waiting
 * for, whatever key the list shows then: listed again later, it is not trusted until compared again. A device that is offline stays listed and
 * keeps its trust; only a removal made on this device drops it.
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
