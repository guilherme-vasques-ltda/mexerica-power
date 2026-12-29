import { AppError } from '@/lib/errors'

import { requireSkillPass } from '../skill-validation/problem'
import { scanSkill } from '../skill-validation/scan'

import { livePackageDeps } from './context'
import { compareVersions, freshPackage, packageContents, textHash, updatedPackage } from './model'

import type { BotBundleArchive } from '@/lib/agent/bot-import/archive'
import type { PackageDeps } from './context'
import type { InstalledPackage, PackageContents } from './model'
import type { BotPackageRow, PackageOwner } from './store'

/** The package's contents once every skill passed the same check any installed skill does. */
export async function checkedPackage(
  archive: Pick<BotBundleArchive, 'manifest' | 'files'>,
): Promise<PackageContents | null> {
  const contents = packageContents(archive.manifest, archive.files)

  for (const skill of contents?.skills ?? [])
    requireSkillPass(
      await scanSkill(new Map(skill.files.map((file) => [file.path, Buffer.from(file.text)])), {
        sourcePath: skill.key,
      }),
    )

  return contents
}

/** Leaves the package's skills, commands and starting notes with this Bot alone. */
export async function installPackage(
  owner: PackageOwner,
  archive: Pick<BotBundleArchive, 'manifest' | 'files'>,
  deps: Pick<PackageDeps, 'store' | 'now'> = livePackageDeps,
  inserted?: (row: BotPackageRow) => void,
): Promise<void> {
  const contents = await checkedPackage(archive)

  if (contents) await deps.store.install(owner, freshPackage(contents), deps.now(), inserted)
}

export type UpdateSteps = {
  instructions: () => Promise<string>
  /** False when the instructions are no longer `from`, so an edit made meanwhile is not lost. */
  saveInstructions: (from: string, to: string) => Promise<boolean>
  /** Adds the routines with these keys, turned off. */
  addRoutines: (keys: string[]) => Promise<string[]>
}

export type PackageUpdate = {
  installed: InstalledPackage
  status: 'updated' | 'current'
  /** The person changed the instructions, so theirs stayed. */
  instructionsKept: boolean
  warnings: string[]
}

const changed = () =>
  new AppError(409, 'package_changed', 'This Bot changed meanwhile. Open it again and retry.')

/**
 * Updates one Bot in place. What the person wrote stays: their instructions, the notes they edited or
 * deleted, their routines, name, face and conversations. Every step can be repeated after a failure.
 */
export async function updatePackage(
  owner: PackageOwner,
  archive: Pick<BotBundleArchive, 'manifest' | 'files'>,
  steps: UpdateSteps,
  deps: Pick<PackageDeps, 'store' | 'now'> = livePackageDeps,
): Promise<PackageUpdate> {
  const next = await checkedPackage(archive)
  const old = await deps.store.read(owner)

  if (!next || old?.packageId !== next.packageId)
    throw new AppError(409, 'package_mismatch', 'This package is not the one this Bot came from')
  const order = compareVersions(next.version, old.version)

  if (order < 0)
    throw new AppError(409, 'package_older', 'This Bot already has a newer version of the package')
  const current = await steps.instructions()
  const own = ![old.instructionsHash, textHash(next.instructions)].includes(textHash(current))

  if (order === 0) return { installed: old, status: 'current', instructionsKept: own, warnings: [] }
  const added = next.routines.filter((key) => !old.routines.includes(key))
  const warnings = added.length ? await steps.addRoutines(added) : []

  if (
    !own &&
    current !== next.instructions &&
    !(await steps.saveInstructions(current, next.instructions))
  )
    throw changed()
  const installed = {
    ...updatedPackage(old, next),
    ...(own ? {} : { instructionsHash: textHash(next.instructions) }),
  }

  if (!(await deps.store.replace(owner, installed, deps.now()))) throw changed()

  return { installed, status: 'updated', instructionsKept: own, warnings }
}
