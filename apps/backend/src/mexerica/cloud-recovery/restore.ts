// Puts a team's copy on another install. The old one is confirmed stopped before anything is
// written, and the destination speaks only after its identity is new. A copy holds files only:
// tasks and turns stay with the server, so restoring never runs or queues one.
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

import { Decrypter } from 'age-encryption'

import { meter, unpackTeam } from './archive'
import { RecoveryError, artifactKey, requireIds, sameBinding } from './ports'
import { RESTORE_MARKER } from './scope'

import type { Binding, CatalogEntry, RecoveryPorts, RestoreRecord } from './ports'

export type RestoreInput = {
  userId: string
  teamId: string
  artifactId: string
  /** Repeating it resumes the same restore. */
  restoreId: string
  target: Binding
  /** The empty workspace of the destination. */
  destination: string
}

const absent = (error: NodeJS.ErrnoException) => {
  if (error.code === 'ENOENT') return null
  throw error
}

const markerValue = ({ artifactId, restoreId }: RestoreInput) => `${artifactId}:${restoreId}`
const hasRestoreMarker = async (input: RestoreInput) =>
  (await readFile(join(input.destination, RESTORE_MARKER), 'utf8').catch(absent)) ===
  markerValue(input)

/** Downloads, checks against the catalog before opening, and only then fills the workspace. */
async function writeFiles(input: RestoreInput, entry: CatalogEntry, ports: RecoveryPorts) {
  const { teamId, destination } = input

  if (await hasRestoreMarker(input)) return
  if ((await readdir(destination).catch(absent))?.length)
    throw new RecoveryError('destination_not_empty')
  const staging = await mkdtemp(`${destination}.restoring-`)
  const sealed = join(staging, 'copy.age')
  const files = join(staging, 'files')

  try {
    await mkdir(files, { recursive: true })
    const measured = meter()
    const stored = await ports.storage.get(artifactKey(teamId, entry.artifactId))

    await pipeline(stored, measured.through, createWriteStream(sealed))
    const { size, sha256 } = measured.result()

    if (size !== entry.bytes || sha256 !== entry.sha256) throw new RecoveryError('artifact_damaged')
    const age = new Decrypter()

    age.addIdentity(await ports.keys.identity(teamId))
    const plain = await age.decrypt(
      Readable.toWeb(createReadStream(sealed)) as ReadableStream<Uint8Array>,
    )
    const manifest = await unpackTeam(
      Readable.fromWeb(plain as Parameters<typeof Readable.fromWeb>[0]),
      files,
    )

    if (
      manifest.teamId !== teamId ||
      manifest.artifactId !== entry.artifactId ||
      manifest.imageVersion !== entry.imageVersion
    )
      throw new RecoveryError('artifact_damaged')
    await writeFile(join(files, RESTORE_MARKER), markerValue(input))
    await rename(files, destination)
  } finally {
    await rm(staging, { recursive: true, force: true })
  }
}

async function startRecord(input: RestoreInput, ports: RecoveryPorts): Promise<RestoreRecord> {
  const { teamId, artifactId, restoreId, target } = input
  const saved = await ports.journal.get(teamId, restoreId)

  if (saved) {
    if (saved.artifactId !== artifactId || !sameBinding(saved.target, target))
      throw new RecoveryError('restore_conflict')

    return saved
  }
  const from = await ports.currentBinding(teamId)

  if (!from) throw new RecoveryError('stale_generation')
  if (from.machineId === target.machineId && target.generation <= from.generation)
    throw new RecoveryError('stale_generation')

  return { restoreId, teamId, artifactId, from, target, step: 'fenced' }
}

export async function restoreTeam(
  input: RestoreInput,
  ports: RecoveryPorts,
  prepare?: (record: RestoreRecord) => Promise<void>,
): Promise<RestoreRecord> {
  const { userId, teamId, artifactId, restoreId, target } = input

  requireIds(teamId, artifactId, restoreId)
  if (!(await ports.mayRecover(userId, teamId))) throw new RecoveryError('forbidden')

  return ports.withTeamLock(teamId, async () => {
    const record = await startRecord(input, ports)

    if (record.step === 'ready') return record
    const entry = await ports.catalog.find(teamId, artifactId)

    if (entry?.teamId !== teamId || entry.artifactId !== artifactId)
      throw new RecoveryError('not_found')
    const current = await ports.currentBinding(teamId)

    // Someone else moved the team meanwhile: this restore no longer speaks for it.
    if (!sameBinding(current, record.from) && !sameBinding(current, target))
      throw new RecoveryError('stale_generation')
    await prepare?.(record)
    if (!(await ports.provenDestination(teamId, target, input.destination)))
      throw new RecoveryError('destination_unproven')
    if ((await ports.fence(teamId, record.from)) !== 'stopped')
      throw new RecoveryError('old_generation_running')
    if (record.step === 'fenced') {
      await ports.journal.save(record)
      await writeFiles(input, entry, ports)
      await ports.journal.save({ ...record, step: 'restored' })
    } else if (!(await hasRestoreMarker(input))) throw new RecoveryError('restore_conflict')
    await ports.rotateIdentity(teamId, target, restoreId)
    const ready: RestoreRecord = { ...record, step: 'ready' }

    await ports.journal.save(ready)

    return ready
  })
}
