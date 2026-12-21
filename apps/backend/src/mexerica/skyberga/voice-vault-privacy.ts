// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export const VOICE_VAULT_PATH = '/skyberga/live/voice-vault'

export function isSkybergaVoiceVaultPath(path: string): boolean {
  const scopedPath = path.replace(/^\/teams\/[^/]+/, '')

  return scopedPath === VOICE_VAULT_PATH || scopedPath.startsWith(`${VOICE_VAULT_PATH}/`)
}
