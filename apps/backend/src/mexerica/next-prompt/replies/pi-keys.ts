// The keys a person connected on Pi, offered where the embedded engine's own are: suggested
// replies, quick questions and splitting an issue. Never Mexerica AI nor a subscription sign-in.
import { listOwnLocalRuntimes } from '@/lib/claude-code-preview/local-runtime-catalog'
import { localRuntimeModels } from '@/lib/claude-code-preview/local-runtime-report'

import type { LocalRuntimeInstance } from '@/lib/claude-code-preview/local-runtime-catalog'

/** As Pi names a connection made with a key (pi-connections.mjs). */
const KEY_MODEL = /^key-[a-z\d-]+\/./u

export const piKeyModel = (model: string | undefined): model is string =>
  model !== undefined && KEY_MODEL.test(model)

async function withKeys(
  instance: LocalRuntimeInstance,
  userId: string,
  read: typeof localRuntimeModels,
): Promise<LocalRuntimeInstance> {
  const { local, provider } = instance

  if (provider !== 'pi' || local.ownerUserId !== userId || local.shared || !local.online)
    return instance
  const offered = (await read(instance.id, undefined).catch(() => {}))?.models ?? []
  const models = offered.filter(({ id }) => piKeyModel(id))

  if (!models.length) return instance

  return {
    ...instance,
    local: {
      ...local,
      engine: {
        origin: 'external',
        version: local.engine?.version ?? '',
        kind: 'card',
        models: models.map(({ id }) => id),
        modelNames: Object.fromEntries(models.map(({ id, name }) => [id, name])),
      },
    },
  }
}

/** The person's runtimes, each Pi with the models of the keys connected on it. */
export async function listOwnKeyRuntimes(
  teamId: string,
  userId: string,
  list = listOwnLocalRuntimes,
  read = localRuntimeModels,
): Promise<LocalRuntimeInstance[]> {
  const found = await list(teamId, userId)

  return Promise.all(found.map((instance) => withKeys(instance, userId, read)))
}
