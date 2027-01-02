// A new Agent on OpenCode has no model until someone chooses one, and its person should be able to
// just write. It starts on a model of the AI they connected, kept as if picked before the first
// message; the settings history says nobody chose it, so only such a model is ever replaced
// (next-model.ts). With nothing but OpenCode's own free models, the person is still asked.
import { updateConversationSettings } from '@/lib/agent/db/settings-history'

import { mongoModelCatalogStore } from '../model-catalog/store'

import { rankFirstModels } from './rank'

import type { AgentConversation } from '@/lib/agent/db'
import type { RuntimeModelCatalog } from '@/lib/claude-code-preview/runtime-models'

/** The models to try, best first. A public catalog that cannot be read leaves the listed order. */
export async function firstModels(
  listed: RuntimeModelCatalog['models'],
  store = mongoModelCatalogStore(),
) {
  const catalog = await store.read().catch(() => null)

  return rankFirstModels(listed, catalog?.models ?? [], new Date())
}

/** Keeps the first model for a Bot that has none. False when its AI offers none to start on. */
export async function keepFirstModel(
  bot: AgentConversation,
  listed: RuntimeModelCatalog['models'],
): Promise<boolean> {
  const [first] = await firstModels(listed)

  if (!first) return false
  // A choice made meanwhile stands.
  await updateConversationSettings(
    {
      sessionId: bot.sessionId,
      teamId: bot.teamId,
      claudeCodePreview: { $exists: false },
      settingsRevision: bot.settingsRevision ?? { $exists: false },
    },
    { $set: { 'initialSessionConfig.model': first.id } },
    { actorId: 'system', via: 'first_model' },
  )

  return true
}
