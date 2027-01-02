// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { LIVE_PROVIDERS } from '../../../../packages/skyberga/src/v1.4.ts'
import type { LiveProvider } from '../../../../packages/skyberga/src/v1.4.ts'
import { bool, optional, optionalList } from './env'

/**
 * The Live providers this server offers. Unset or empty offers all of them; an unknown name is
 * ignored, so a list with only unknown names offers none.
 */
export function liveProvidersOf(names: string[]): LiveProvider[] {
  if (names.length === 0) return [...LIVE_PROVIDERS]

  return LIVE_PROVIDERS.filter((provider) => names.includes(provider))
}

export function mexericaSkybergaConfig() {
  return {
    enabled: bool('MEXERICA_SKYBERGA_ENABLED', true),
    planningAiChoice: bool('MEXERICA_SKYBERGA_PLANNING_AI_CHOICE', false),
    live: bool('MEXERICA_SKYBERGA_LIVE', true),
    screenWithRequest: bool('MEXERICA_SKYBERGA_SCREEN_WITH_REQUEST', true),
    voiceVaultWebRTC: bool('MEXERICA_SKYBERGA_VOICE_VAULT_WEBRTC', false),
    liveProviders: liveProvidersOf(optionalList('MEXERICA_SKYBERGA_LIVE_PROVIDERS')),
    // Only these two run through Mexerica Cloud; the others run only with the person's own key.
    liveKeys: {
      gemini_live: optional('MEXERICA_SKYBERGA_GEMINI_LIVE_API_KEY'),
      openai_realtime: optional('MEXERICA_SKYBERGA_OPENAI_REALTIME_API_KEY'),
    } as Partial<Record<LiveProvider, string>>,
  }
}
