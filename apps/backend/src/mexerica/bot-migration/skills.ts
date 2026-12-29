// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { checkedPackage, installPackage } from '../bot-packages/install'
import { PACKAGE_LIMITS } from '../bot-packages/model'

import { isMigration } from './contract'

import type { BotBundleArchive } from '@/lib/agent/bot-import/archive'
import type { ImportedBot } from '@/lib/agent/bot-import/manifest'
import type { BotPackageRow, PackageOwner } from '../bot-packages/store'

const canonical = (path: string) => path.normalize('NFC').toLowerCase()

/** Every file under a skill directory goes with it, so no other item may claim that subtree. */
function checkDirectories(bots: ImportedBot[]) {
  const directories = bots.flatMap((bot) => bot.skills.map(({ directory }) => canonical(directory)))

  if (!directories.length) return
  const roots = new Set(directories)
  const otherFiles = bots.flatMap((bot) => [
    ...bot.files.map(({ path }) => canonical(path)),
    ...(bot.avatar ? [canonical(bot.avatar)] : []),
  ])

  if (roots.size !== directories.length || otherFiles.some((path) => roots.has(path)))
    throw new Error('Shared migration skill directory')
  for (const path of [...directories, ...otherFiles]) {
    for (let end = path.indexOf('/'); end !== -1; end = path.indexOf('/', end + 1))
      if (roots.has(path.slice(0, end))) throw new Error('Overlapping migration skill directory')
  }
}

/** Project only the reviewed skills into the existing single-Bot package reader. */
function skillPackage(
  bot: ImportedBot,
  archive: BotBundleArchive,
): Pick<BotBundleArchive, 'manifest' | 'files'> {
  const declared = archive.manifest.bots.find((item) => item.key === bot.key)
  const skills = bot.skills.map(({ key, directory, version }) => {
    if (!declared?.skills.some((skill) => skill.key === key && skill.directory === directory))
      throw new Error('Unknown migration skill')

    return { key, directory, ...(version ? { version } : {}) }
  })
  const prefixes = skills.map(({ directory }) => `${directory}/`)
  const files = new Map<string, Uint8Array>()
  let size = 0

  // Bound the whole Bot before the package reader decodes the individual files.
  for (const [path, bytes] of archive.files) {
    if (!prefixes.some((prefix) => path.startsWith(prefix))) continue
    size += bytes.byteLength
    if (size > PACKAGE_LIMITS.skillBytes) throw new Error('Package skill size limit')
    files.set(path, bytes)
  }

  return {
    files,
    manifest: {
      format: archive.manifest.format,
      version: archive.manifest.version,
      // A colon keeps the internal id outside the set of updatable catalog package keys.
      source: {
        application: 'mexerica-package',
        packageId: `${isMigration(archive.manifest) ? 'migration' : 'import'}:${bot.key}`,
        version: '1.0.0',
      },
      bots: [
        {
          key: bot.key,
          name: bot.name,
          skills,
          instructions: '',
          memories: [],
          files: [],
          schedules: [],
          manualTasks: [],
        },
      ],
      chats: [],
    },
  }
}

export async function checkMigrationSkills(archive: BotBundleArchive): Promise<void> {
  const { bots } = archive.manifest

  checkDirectories(bots)
  for (const bot of bots) {
    if (bot.skills.length) await checkedPackage(skillPackage(bot, archive))
  }
}

export async function installMigrationSkills(
  owner: PackageOwner,
  bot: ImportedBot,
  archive: BotBundleArchive,
  inserted?: (row: BotPackageRow) => void,
): Promise<void> {
  if (!bot.skills.length) return
  checkDirectories(archive.manifest.bots)
  await installPackage(owner, skillPackage(bot, archive), undefined, inserted)
}
