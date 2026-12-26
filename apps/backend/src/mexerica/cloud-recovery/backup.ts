// The team's copy, encrypted with the official age library for that team alone, its export,
// and which copies a retention setting would let go. Nothing here deletes anything.
import { randomUUID } from 'node:crypto'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

import { Encrypter } from 'age-encryption'

import { meter, packTeam } from './archive'
import { RecoveryError, artifactKey, requireIds, sameBinding } from './ports'

import type { Binding, CatalogEntry, RecoveryPorts } from './ports'

/** Runs for the team's current install only: a replaced computer cannot add copies. */
export async function backupTeam(
  input: { teamId: string; source: Binding; root: string; imageVersion: string },
  ports: RecoveryPorts,
  now = new Date(),
): Promise<CatalogEntry> {
  const { teamId, source, root, imageVersion } = input

  requireIds(teamId)

  return ports.withTeamLock(teamId, async () => {
    if (!sameBinding(await ports.currentBinding(teamId), source))
      throw new RecoveryError('stale_generation')
    if ((await ports.workspaceOf(teamId)) !== root) throw new RecoveryError('forbidden')
    const artifactId = randomUUID()
    const age = new Encrypter()

    age.addRecipient(await ports.keys.recipient(teamId))
    const plain = packTeam(root, { teamId, artifactId, imageVersion })
    const encrypted = await age.encrypt(Readable.toWeb(plain) as ReadableStream<Uint8Array>)
    const measured = meter()
    const sealed = Readable.fromWeb(encrypted as Parameters<typeof Readable.fromWeb>[0])

    // Joined before storage starts reading, so a failure while packing is never left unheard.
    // Both sides finish, the storage with its own cleanup, before this returns.
    const packing = pipeline(sealed, measured.through)
    const storing = ports.storage
      .put(artifactKey(teamId, artifactId), measured.through)
      .catch((error: unknown) => {
        measured.through.destroy()
        throw error
      })
    const [packed, stored] = await Promise.allSettled([packing, storing])

    if (packed.status === 'rejected') throw packed.reason
    if (stored.status === 'rejected') throw stored.reason
    const { size, sha256 } = measured.result()
    const entry = {
      artifactId,
      teamId,
      source,
      imageVersion,
      sha256,
      bytes: size,
      createdAt: now,
    }

    await ports.catalog.add(entry)

    return entry
  })
}

/** The same files as a copy, unencrypted, handed to someone allowed to take them. */
export async function exportTeam(
  input: { userId: string; teamId: string; root: string; imageVersion: string },
  ports: Pick<RecoveryPorts, 'mayRecover' | 'workspaceOf'>,
): Promise<Readable> {
  const { userId, teamId, root, imageVersion } = input

  requireIds(teamId)
  if (!(await ports.mayRecover(userId, teamId)) || (await ports.workspaceOf(teamId)) !== root)
    throw new RecoveryError('forbidden')

  return packTeam(root, { teamId, artifactId: randomUUID(), imageVersion })
}

/**
 * The copies of one team older than the configured period, never its newest. The period has no
 * default, and removing is someone else's decision.
 */
export function pastRetention(entries: CatalogEntry[], keepDays: number, now: Date) {
  if (!Number.isInteger(keepDays) || keepDays < 1) throw new RangeError('keepDays')
  const limit = now.getTime() - keepDays * 86_400_000
  const newest = new Map<string, number>()

  for (const { teamId, createdAt } of entries)
    newest.set(teamId, Math.max(newest.get(teamId) ?? 0, createdAt.getTime()))

  return entries.filter(
    ({ teamId, createdAt }) =>
      createdAt.getTime() < limit && createdAt.getTime() !== newest.get(teamId),
  )
}
