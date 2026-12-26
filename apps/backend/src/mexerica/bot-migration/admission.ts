import { config } from '@/config'
import { importedFileReferences } from '@/lib/agent/bot-import/files'
import { AppError } from '@/lib/errors'
import { assertNoSecretInInstructions } from '@/mexerica/instruction-secrets'

import { checkMigrationSkills } from './skills'

import type { BotBundleArchive } from '@/lib/agent/bot-import/archive'

export function requireMigrationAccess(signedIn: boolean) {
  if (!config.agent.botMigration || !signedIn)
    throw new AppError(403, 'bot_migration_unavailable', 'Bot migration is unavailable')
}

// Check the whole plan before allocating a Bot, including the length after replacing
// file references. A session id is a UUID allocated by newImportBatch.
export async function checkMigration(archive: BotBundleArchive, signedIn: boolean) {
  requireMigrationAccess(signedIn)
  for (const bot of [...archive.manifest.bots, ...archive.manifest.chats]) {
    await assertNoSecretInInstructions(bot.instructions)
    const files = 'files' in bot ? bot.files : []

    for (const text of [bot.instructions, ...bot.schedules.map((schedule) => schedule.prompt)])
      importedFileReferences(text, files, '00000000-0000-4000-8000-000000000000')
  }
  await checkMigrationSkills(archive)
}
