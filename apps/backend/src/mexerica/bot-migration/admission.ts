import { config } from '@/config'
import { importedFileReferences } from '@/lib/agent/bot-import/files'
import { agentConversations } from '@/lib/agent/db/shared'
import { runtimeModelCatalog } from '@/lib/claude-code-preview/runtime-models'
import { AppError } from '@/lib/errors'
import { assertNoSecretInInstructions } from '@/mexerica/instruction-secrets'

import { isMigration } from './contract'
import { checkMigrationSkills } from './skills'

import type { ImportBatch, ImportSelection } from '@/lib/agent/bot-import/batch'
import type { BotBundleArchive } from '@/lib/agent/bot-import/archive'

export function requireMigrationAccess(signedIn: boolean) {
  if (!config.agent.botMigration || !signedIn)
    throw new AppError(403, 'bot_migration_unavailable', 'Bot migration is unavailable')
}

// Check the whole plan before allocating a Bot, including the length after replacing
// file references. A session id is a UUID allocated by newImportBatch.
export async function checkMigration(archive: BotBundleArchive, signedIn: boolean) {
  requireMigrationAccess(signedIn)
  await checkBundleInstructions(archive)
  await checkMigrationSkills(archive)
}

export async function checkBundleInstructions(archive: BotBundleArchive) {
  for (const bot of [...archive.manifest.bots, ...archive.manifest.chats]) {
    await assertNoSecretInInstructions(bot.instructions)
    const files = 'files' in bot ? bot.files : []

    for (const text of [bot.instructions, ...bot.schedules.map((schedule) => schedule.prompt)])
      importedFileReferences(text, files, '00000000-0000-4000-8000-000000000000')
  }
}

// Only the destination's advertised model IDs are valid. Never use a source
// string to probe a provider or choose a connection on behalf of the importer.
export async function checkMigrationModels(
  batch: ImportBatch,
  selection: ImportSelection,
  read = runtimeModelCatalog,
) {
  const { models } = selection

  if (!models?.length) return
  if (
    !isMigration(batch.manifest) ||
    new Set(models.map(({ key }) => key)).size !== models.length ||
    models.some(({ key }) => !selection.botKeys.includes(key))
  )
    throw new AppError(400, 'invalid_import_selection', 'Choose a model for a selected Bot')
  const done = new Set(
    batch.items.filter((i) => i.kind === 'bot' && i.state === 'applied').map((i) => i.key),
  )

  if (batch.selection) {
    const candidates = batch.items.filter(
      (item) =>
        item.kind === 'bot' && !done.has(item.key) && models.some(({ key }) => item.key === key),
    )

    if (candidates.length) {
      const existing = new Set(
        await agentConversations().distinct('sessionId', {
          userId: batch.userId,
          teamId: batch.teamId,
          migratedBot: true,
          sessionId: { $in: candidates.map(({ sessionId }) => sessionId) },
        }),
      )

      for (const item of candidates) if (existing.has(item.sessionId)) done.add(item.key)
    }
  }
  const needed = models.filter(({ key }) => !done.has(key))

  if (!needed.length) return
  const available = await read(batch.teamId, batch.runtimeId, undefined, batch.userId)
  const offered = new Set(available.models.map(({ id }) => id))

  if (needed.some(({ model }) => model === 'default' || !offered.has(model)))
    throw new AppError(
      409,
      'model_unavailable',
      'That model can no longer be used here. Clear the model choice and try again.',
    )
}
