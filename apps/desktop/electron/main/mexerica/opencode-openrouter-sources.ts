import path from 'node:path'

import { userDir } from '../local-runtime/controller-types.ts'
import { compatibleStore, readCustomProviders } from '../local-runtime/custom-provider.ts'

import { credentialRef, isCompatibleConnection } from './compatible-connection.ts'
import { isOpenRouterUrl } from './openrouter-usage.ts'

import type { KeyStore } from './compatible-connection.ts'
import type { OpenRouterSource } from './openrouter-usage-sampler.ts'

/**
 * This owner's OpenCode connections to OpenRouter: the computer's own OpenCode and each added
 * one, each through its own saved credential binding, never a key shared between them.
 */
export function openCodeOpenRouterSources(
  dataDir: string,
  keys: KeyStore,
  userId: string,
  instances: readonly { instanceId: string; provider: string; state?: string }[],
): OpenRouterSource[] {
  const runtimes: { dir: string; instanceId?: string }[] = [
    { dir: userDir(dataDir, userId) },
    ...instances
      .filter((instance) => instance.provider === 'opencode' && instance.state !== 'pending')
      .map(({ instanceId }) => ({
        instanceId,
        dir: userDir(path.join(dataDir, 'instances', instanceId), userId),
      })),
  ]

  return runtimes.flatMap(({ dir, instanceId }): OpenRouterSource[] => {
    try {
      const saved = readCustomProviders(dir).opencode

      if (
        !isCompatibleConnection(saved) ||
        !saved[credentialRef] ||
        !isOpenRouterUrl(saved.baseUrl)
      )
        return []

      return [
        {
          provider: 'opencode',
          ...(instanceId ? { instanceId } : {}),
          key: async () => {
            const key = await compatibleStore(keys, dir).read(saved)
            const current = readCustomProviders(dir).opencode

            return current?.[credentialRef] === saved[credentialRef] &&
              current?.baseUrl === saved.baseUrl &&
              current?.type === saved.type
              ? key
              : null
          },
        },
      ]
    } catch {
      return []
    }
  })
}
