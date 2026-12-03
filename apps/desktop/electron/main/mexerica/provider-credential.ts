import { readFileSync } from 'node:fs'
import path from 'node:path'

import type { CustomProvider } from '../local-runtime/custom-provider.ts'

export const boundProviderAccount = (account: string) => `${account}:bound-v1`

export function bindProviderKey(provider: CustomProvider, key: string): string {
  return JSON.stringify([provider.type ?? 'custom', provider.baseUrl, key])
}

export function boundProviderKey(provider: CustomProvider, stored: string | null): string | null {
  if (!stored) return null
  try {
    const decoded: unknown = JSON.parse(stored)

    if (
      Array.isArray(decoded) &&
      decoded.length === 3 &&
      decoded[0] === (provider.type ?? 'custom') &&
      decoded[1] === provider.baseUrl &&
      typeof decoded[2] === 'string' &&
      /^\S{1,4096}$/u.test(decoded[2])
    )
      return decoded[2]
  } catch {
    return null
  }
  return null
}

export function openCodeDestinationMatches(
  home: string,
  provider: CustomProvider,
  id: string,
  keyReference: string,
): boolean {
  try {
    const file = path.join(home, '.config', 'opencode', 'opencode.json')
    const config = JSON.parse(readFileSync(file, 'utf8')) as {
      provider?: Record<
        string,
        { options?: { apiKey?: string; baseURL?: string; resourceName?: string } }
      >
    }
    const options = config.provider?.[id]?.options
    if (options?.apiKey !== keyReference) return false

    return provider.type === 'azure'
      ? options.resourceName === new URL(provider.baseUrl).hostname.split('.')[0] &&
          options.baseURL === undefined
      : options.baseURL === provider.baseUrl
  } catch {
    return false
  }
}
