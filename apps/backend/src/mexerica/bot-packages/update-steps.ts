import { importedRoutines } from '@/lib/agent/bot-import/operations'
import { agentConversations } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'
import { assertNoSecretInInstructions } from '@/mexerica/instruction-secrets'

import type { BotBundleArchive } from '@/lib/agent/bot-import/archive'
import type { UpdateSteps } from './install'
import type { PackageOwner } from './store'

/** An update's writes outside the package's own record, each on the Bot's owner's row only. */
export function packageUpdateSteps(
  { botId, teamId, ownerId }: PackageOwner,
  { manifest }: BotBundleArchive,
): UpdateSteps {
  const scope = { sessionId: botId, teamId, userId: ownerId }

  return {
    async instructions() {
      const bot = await agentConversations().findOne(scope, { projection: { instructions: 1 } })

      if (!bot) throw new AppError(404, 'not_found', 'Bot not found')

      return bot.instructions ?? ''
    },
    async saveInstructions(from, to) {
      await assertNoSecretInInstructions(to)
      const saved = await agentConversations().updateOne(
        from
          ? { ...scope, instructions: from }
          : { ...scope, $or: [{ instructions: '' }, { instructions: { $exists: false } }] },
        { $set: { instructions: to } },
      )

      return saved.matchedCount === 1
    },
    async addRoutines(keys) {
      const [bot] = manifest.bots

      if (!bot) return []
      const { warnings } = await importedRoutines(
        { id: `package:${botId}`, userId: ownerId, teamId, manifest },
        { kind: 'bot', key: bot.key, sessionId: botId },
        {
          ...bot,
          manualTasks: [],
          schedules: bot.schedules.filter((routine) => keys.includes(routine.key)),
        },
        false,
      )

      return warnings
    },
  }
}
