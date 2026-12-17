// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { bool, optional } from './env'

export function mexericaSkybergaConfig() {
  return {
    enabled: bool('MEXERICA_SKYBERGA_ENABLED', true),
    live: bool('MEXERICA_SKYBERGA_LIVE', true),
    liveKeys: {
      gemini_live: optional('MEXERICA_SKYBERGA_GEMINI_LIVE_API_KEY'),
      openai_realtime: optional('MEXERICA_SKYBERGA_OPENAI_REALTIME_API_KEY'),
    },
  }
}
