import type { CardId } from './connectAiDraft'

/** Keys sold as a coding plan: a monthly plan with its own key, not pay per use. */
export const PLAN_CARDS: ReadonlySet<CardId> = new Set<CardId>([
  'kimi-coding',
  'opencode-go',
  'qwen-token-plan',
  'qwen-token-plan-cn',
  'xiaomi-token-plan-ams',
  'xiaomi-token-plan-cn',
  'xiaomi-token-plan-sgp',
  'zai',
  'zai-coding-cn',
])
