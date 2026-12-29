// The chats and project folders inside an area, counted one by one. Only the counts go in the report.
import path from 'node:path'

import { AREA_PATHS } from './areas.ts'
import { hasUnsentWork } from './unsent.ts'

import type { Stats } from 'node:fs'
import type { DiskAreaId, DiskParts } from '../../../../shared/mexerica/disk-space.ts'
import type { Repository } from './unsent.ts'

const DAY_MS = 86_400_000

/** Something counts as idle only after this many days without a change. */
export const IDLE_DAYS = 5
/** Past this many repositories in one folder the rest are not asked, and it says so. */
const MAX_REPOSITORIES = 30

/** One chat or one project folder. */
export type Unit = {
  newest: number
  repositories: Repository[]
  unsure: boolean
  /** The first repository found with work that no remote has; never part of the report. */
  unsentIn?: string
}

export const idleDaysOf = (newest: number, now: number) =>
  Math.max(0, Math.floor((now - newest) / DAY_MS))

/** A bare repository has no `.git` to ask through, so its folder is one Git could not tell about. */
export const isBare = (folder: string, names: string[]) =>
  ['HEAD', 'objects', 'refs'].every((name) => names.includes(name)) &&
  !folder.split(path.sep).includes('.git')

/** Which chat or project folder this is part of; it starts one when it is the first of it. */
export function unitOf(units: Unit[], id: DiskAreaId, below: string, stat: Stats, unit?: Unit) {
  const { chats, folders } = AREA_PATHS[id]

  if (unit || !(chats?.test(below) || (folders?.test(below) && stat.isDirectory()))) return unit
  const next: Unit = { newest: 0, repositories: [], unsure: false }

  units.push(next)

  return next
}

export async function askGit(unit: Unit, late: () => boolean) {
  const { repositories } = unit

  if (repositories.length > MAX_REPOSITORIES) unit.unsure = true
  for (const repository of repositories.slice(0, MAX_REPOSITORIES)) {
    if (late() || unit.unsentIn) return
    await hasUnsentWork(repository).then(
      (unsent) => {
        if (unsent) unit.unsentIn = repository.root
      },
      () => {
        unit.unsure = true
      },
    )
  }
}

export function partsOf(id: DiskAreaId, units: Unit[], now: number): DiskParts {
  const idle = units.filter(({ newest }) => idleDaysOf(newest, now) > IDLE_DAYS).length

  if (!AREA_PATHS[id].folders) return { total: units.length, idle }

  return {
    total: units.length,
    idle,
    outside: units.filter((unit) => unit.repositories.length === 0 && !unit.unsure).length,
    unsent: units.filter(({ unsentIn }) => unsentIn).length,
    unsure: units.filter(({ unsentIn, unsure }) => unsure && !unsentIn).length,
  }
}
