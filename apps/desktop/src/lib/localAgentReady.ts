import type { LocalAgentProvider } from '../api/device-types.ts'

/** Must match `localRuntimeId` in the backend. */
export function localAgentId(
  userId: string,
  deviceId: string,
  provider: LocalAgentProvider,
): string {
  const id = `local_${userId}_${deviceId}`

  return provider === 'claude-code' ? id : `${id}_${provider}`
}
