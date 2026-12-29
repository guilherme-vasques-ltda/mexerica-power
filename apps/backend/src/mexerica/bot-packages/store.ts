import { db } from '@/lib/db'

import type { InstalledPackage } from './model'

export type PackageOwner = { botId: string; teamId: string; ownerId: string }

export type BotPackageRow = InstalledPackage & {
  /** The Bot's conversation id. */
  _id: string
  teamId: string
  ownerId: string
  installedAt: Date
  updatedAt: Date
}

export const BOT_PACKAGES_COLLECTION = 'mexerica_bot_packages'

export const botPackages = () => db().collection<BotPackageRow>(BOT_PACKAGES_COLLECTION)

export type PackageStore = {
  read(owner: PackageOwner): Promise<InstalledPackage | null>
  /** Written once: a retried import finds it and leaves what the person did since. */
  install(
    owner: PackageOwner,
    installed: InstalledPackage,
    now: Date,
    inserted?: (row: BotPackageRow) => void,
  ): Promise<void>
  /** False when someone changed it since `installed.revision - 1` was read. */
  replace(owner: PackageOwner, installed: InstalledPackage, now: Date): Promise<boolean>
  list(
    teamId: string,
    ownerId: string,
  ): Promise<{ botId: string; packageId: string; version: string }[]>
}

const scope = ({ botId, teamId, ownerId }: PackageOwner) => ({ _id: botId, teamId, ownerId })

/** A row counts only for the owner it was installed by: a Bot handed over leaves it behind. */
export const mongoPackageStore: PackageStore = {
  read: (owner) => botPackages().findOne(scope(owner)),
  async install(owner, installed, now, inserted) {
    const result = await botPackages().updateOne(
      { _id: owner.botId },
      {
        $setOnInsert: {
          teamId: owner.teamId,
          ownerId: owner.ownerId,
          ...installed,
          installedAt: now,
          updatedAt: now,
        },
      },
      { upsert: true },
    )

    if (inserted && result.upsertedCount)
      inserted({ ...scope(owner), ...installed, installedAt: now, updatedAt: now })
  },
  async replace(owner, installed, now) {
    const result = await botPackages().updateOne(
      { ...scope(owner), revision: installed.revision - 1 },
      { $set: { ...installed, updatedAt: now } },
    )

    return result.matchedCount === 1
  },
  async list(teamId, ownerId) {
    const rows = await botPackages()
      .find({ teamId, ownerId }, { projection: { packageId: 1, version: 1 } })
      .sort({ installedAt: 1, _id: 1 })
      .limit(500)
      .toArray()

    return rows.map((row) => ({ botId: row._id, packageId: row.packageId, version: row.version }))
  },
}

export const eraseBotPackages = async (filter: { teamId: string } | { ownerId: string }) => {
  await botPackages().deleteMany(filter)
}
